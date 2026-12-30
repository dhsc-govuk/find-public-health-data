import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replaceObservationSeries } from '../../internal-read-models/src/observation-series.ts';
import type { Database } from './client.ts';
import { dimensionKey } from './dimension-key.ts';
import { listIndicatorFacets, searchIndicators } from './indicator-repository.ts';
import { listIndicatorsOfInterest } from './indicators-of-interest.ts';
import {
  area,
  areaType,
  dimensionType,
  dimensionValue,
  IMPORTED_INDICATOR_TEAM_ID,
  indicator,
  indicatorVersion,
  observation,
  observationDimension,
  publishedViews,
  SYSTEM_USER_IDS,
  uploadBatch,
  valueType,
} from './schema/index.ts';
import { getAreaTrendSummary } from './scope-trends.ts';
import { apiLogin, createTestDb, type TestDb } from './testing.ts';

const COUNCILS = Array.from({ length: 20 }, (_, index) => `E1000${String(index).padStart(4, '0')}`);
const [FIRST = '', SECOND = '', THIRD = ''] = COUNCILS;
const ABOLISHED = 'E10009999';
const REGION = 'E12000001';
const SUPPRESSED = 'E40000001';
let database: TestDb;
let publicDb: Database;
const areaIds = new Map<string, string>();
const sexIds = new Map<string, string>();
let sexTypeId: string;

beforeAll(async () => {
  database = await createTestDb();
  publicDb = database.connectDb({ login: apiLogin('public_api') });
  const [type, obsolete] = await database.db
    .insert(areaType)
    .values([
      { name: 'Any', hierarchyType: 'Administrative', displayGroup: 'Any' },
      { name: 'County obsolete 2023', hierarchyType: 'Administrative' },
    ])
    .returning();
  if (!type || !obsolete) throw new Error('Area type fixture missing');
  const areas = await database.db
    .insert(area)
    .values(
      ['E92000001', REGION, SUPPRESSED, ABOLISHED, ...COUNCILS].map((code) => ({
        code,
        name: code,
        areaTypeId: code === ABOLISHED ? obsolete.id : type.id,
      })),
    )
    .returning();
  for (const { code, id } of areas) areaIds.set(code, id);
  const [sexType] = await database.db
    .insert(dimensionType)
    .values({ name: 'Sex', dimensionClass: 'core' })
    .returning();
  if (!sexType) throw new Error('Sex fixture missing');
  sexTypeId = sexType.id;
  const sexes = await database.db
    .insert(dimensionValue)
    .values(
      ['Male', 'Female'].map((name, sortOrder) => ({
        dimensionTypeId: sexTypeId,
        name,
        sortOrder,
      })),
    )
    .returning();
  for (const { name, id } of sexes) sexIds.set(name, id);
});

afterAll(async () => {
  await database.drop();
});

/** Publishes yearly values from 2020, by area code, with intervals 0.5 either side. */
async function publish(
  name: string,
  polarity: 'higher-is-better' | 'lower-is-better' | 'no-polarity',
  values: Record<string, (number | null)[]>,
  {
    sexes = [],
    periodType,
    years = 1,
  }: { sexes?: string[]; periodType?: 'cumulative-quarter-2020-01-01'; years?: number } = {},
) {
  const { db } = database;
  const [proportion] = await db.select().from(valueType).where(eq(valueType.name, 'Proportion'));
  const [identity] = await db
    .insert(indicator)
    .values({ teamId: IMPORTED_INDICATOR_TEAM_ID })
    .returning();
  if (!proportion || !identity) throw new Error('Indicator fixture missing');
  const [version] = await db
    .insert(indicatorVersion)
    .values({
      indicatorId: identity.id,
      name,
      slug: name.toLowerCase().replaceAll(' ', '-'),
      polarity,
      valueTypeId: proportion.id,
      status: 'published',
      publishedAt: new Date('2026-01-01T00:00:00Z'),
      createdBy: SYSTEM_USER_IDS.pholioMigration,
      updatedBy: SYSTEM_USER_IDS.pholioMigration,
    })
    .returning();
  if (!version) throw new Error('Version fixture missing');
  const [batch] = await db
    .insert(uploadBatch)
    .values({
      indicatorId: identity.id,
      indicatorVersionId: version.id,
      originalFilename: 'interest.csv',
      uploadedBy: SYSTEM_USER_IDS.pholioMigration,
      status: 'processed',
    })
    .returning();
  if (!batch) throw new Error('Batch fixture missing');
  await db
    .update(indicatorVersion)
    .set({ uploadBatchId: batch.id })
    .where(eq(indicatorVersion.id, version.id));
  for (const [offset, sex] of (sexes.length ? sexes : [undefined]).entries()) {
    const dimension = sex ? sexIds.get(sex) : undefined;
    const rows = await db
      .insert(observation)
      .values(
        Object.entries(values).flatMap(([code, series]) =>
          series.map((entry, index) => {
            const value = entry === null ? null : entry + offset * 100;
            return {
              indicatorId: identity.id,
              areaId: areaIds.get(code) as string,
              fromDate: periodType ? '2020-01-01' : `${2021 + index - years}-01-01`,
              toDate: `${2020 + index}-12-31`,
              value,
              // A proportion's trend is worked out from its count and denominator.
              count: value === null ? null : value * 100,
              denominator: 10000,
              lowerCi95: value === null ? null : value - 0.5,
              upperCi95: value === null ? null : value + 0.5,
              dimensionKey: dimension ? dimensionKey([dimension]) : '',
              uploadBatchId: batch.id,
              ...(periodType ? { periodType } : {}),
            };
          }),
        ),
      )
      .returning();
    if (dimension)
      await db.insert(observationDimension).values(
        rows.map(({ id }) => ({
          observationId: id,
          dimensionValueId: dimension,
          dimensionTypeId: sexTypeId,
        })),
      );
  }
  await replaceObservationSeries(db, identity.id, batch.id, null);
  return identity.id;
}

/** Every council's place is its number at every period, unless a series is given for it. */
const inOrder = (overrides: Record<string, (number | null)[]> = {}) => ({
  E92000001: [10, 10, 10, 10, 10],
  ...Object.fromEntries(COUNCILS.map((code, index) => [code, Array(5).fill(index + 1)])),
  ...overrides,
});

const named = async (code: string, name: string) =>
  (await listIndicatorsOfInterest(publicDb, publishedViews, code)).indicators.find(
    (entry) => entry.name === name,
  );

it('ranks an area among its type, either way round, and dates a persistent standing', async () => {
  await publish('Low is good', 'lower-is-better', inOrder());
  await publish('High is good', 'higher-is-better', inOrder());
  expect(await named(SECOND, 'Low is good')).toMatchObject({
    toDate: '2024-12-31',
    value: 2,
    englandValue: 10,
    rank: { best: 2, worst: 19, areas: 20 },
    persistentSince: { fromDate: '2020-01-01', toDate: '2020-12-31' },
  });
  expect(await named(SECOND, 'High is good')).toMatchObject({
    rank: { best: 19, worst: 2, areas: 20 },
  });
  expect(await named(THIRD, 'Low is good')).toMatchObject({ rank: null, persistentSince: null });
});

it('leaves abolished councils out of the ranking', async () => {
  await publish('Abolished', 'lower-is-better', inOrder({ [ABOLISHED]: [0, 0, 0, 0, 0] }));
  expect(await named(FIRST, 'Abolished')).toMatchObject({
    rank: { best: 1, worst: 20, areas: 20 },
  });
  expect(await listIndicatorsOfInterest(publicDb, publishedViews, FIRST)).toMatchObject({
    rankedAreas: 20,
  });
});

it('is not persistent after one period outside the tenth, or with fewer than five', async () => {
  await publish('Lapsed', 'lower-is-better', inOrder({ [FIRST]: [1, 1, 15, 1, 1] }));
  await publish('Short', 'lower-is-better', inOrder({ [FIRST]: [null, 1, 1, 1, 1] }));
  for (const name of ['Lapsed', 'Short'])
    expect(await named(FIRST, name)).toMatchObject({
      rank: { best: 1 },
      persistentSince: null,
    });
});

it('does not rank an area whose figures are older than its type’s', async () => {
  await publish('Late', 'lower-is-better', inOrder({ [FIRST]: [1, 1, 1, 1] }));
  expect(await named(FIRST, 'Late')).toMatchObject({ toDate: '2023-12-31', rank: null });
});

it('still ranks a type whose newest figures are a year behind England’s', async () => {
  await publish('Behind', 'lower-is-better', {
    ...inOrder(),
    E92000001: [10, 10, 10, 10, 10, 10],
  });
  expect(await named(FIRST, 'Behind')).toMatchObject({ toDate: '2024-12-31', rank: { best: 1 } });
});

it('shares a place between ties', async () => {
  await publish('Tied', 'lower-is-better', inOrder({ [SECOND]: [1, 1, 1, 1, 1] }));
  expect(await named(FIRST, 'Tied')).toMatchObject({ rank: { best: 1 } });
  expect(await named(SECOND, 'Tied')).toMatchObject({ rank: { best: 1 } });
});

it('is not persistent after a period when every area tied', async () => {
  const tiedOnce = Object.fromEntries(
    COUNCILS.map((code, index) => [code, [index + 1, index + 1, 7, index + 1, index + 1]]),
  );
  await publish('Tied once', 'lower-is-better', inOrder(tiedOnce));
  expect(await named(FIRST, 'Tied once')).toMatchObject({
    rank: { best: 1 },
    persistentSince: null,
  });
});

it('is not persistent across a cumulative total the area has no value for', async () => {
  const six = Object.fromEntries(
    COUNCILS.map((code, index) => [code, Array<number | null>(6).fill(index + 1)]),
  );
  await publish(
    'Cumulative gap',
    'lower-is-better',
    { E92000001: Array(6).fill(10), ...six, [FIRST]: [1, 1, 1, 1, null, 1] },
    { periodType: 'cumulative-quarter-2020-01-01' },
  );
  expect(await named(FIRST, 'Cumulative gap')).toMatchObject({
    rank: { best: 1 },
    persistentSince: null,
  });
  expect(await named(SECOND, 'Cumulative gap')).toMatchObject({
    persistentSince: { toDate: '2021-12-31' },
  });
});

it('does not rank a month behind its type’s when the months differ in length', async () => {
  const months = [
    ['2024-01-31', '2024-02-28'],
    ['2024-03-01', '2024-03-31'],
  ] as const;
  const id = await publish('Monthly', 'lower-is-better', {
    E92000001: [10, 10],
    ...Object.fromEntries(COUNCILS.map((code, index) => [code, [index + 1, index + 1]])),
    [FIRST]: [1],
  });
  for (const [index, [fromDate, toDate]] of months.entries())
    await database.db
      .update(observation)
      .set({ fromDate, toDate })
      .where(and(eq(observation.indicatorId, id), eq(observation.toDate, `${2020 + index}-12-31`)));
  expect(await named(FIRST, 'Monthly')).toMatchObject({ toDate: '2024-02-28', rank: null });
});

it('leaves out indicators with no better direction, and England', async () => {
  await publish('Neither', 'no-polarity', inOrder());
  expect(await named(FIRST, 'Neither')).toBeUndefined();
  expect(await listIndicatorsOfInterest(publicDb, publishedViews, 'E92000001')).toEqual({
    rankedAreas: 0,
    indicators: [],
  });
});

it('compares a type with too few areas with England alone', async () => {
  await publish('Regional', 'lower-is-better', { E92000001: [10], [REGION]: [5] });
  const { rankedAreas, indicators } = await listIndicatorsOfInterest(
    publicDb,
    publishedViews,
    REGION,
  );
  expect(rankedAreas).toBe(1);
  expect(indicators).toMatchObject([{ name: 'Regional', rank: null, englandValue: 10 }]);
});

it('counts trends only for the indicators with a value for the area', async () => {
  const total = async () => (await getAreaTrendSummary(publicDb, publishedViews, REGION)).total;
  const before = await total();
  await publish('No value here', 'lower-is-better', { E92000001: [1], [REGION]: [null] });
  expect(await total()).toBe(before);
  await publish('Value here', 'lower-is-better', { E92000001: [1], [REGION]: [1] });
  expect(await total()).toBe(before + 1);
});

it("sorts indicators by the named area's trends rather than England's", async () => {
  const rising = [1, 3, 5, 7, 9];
  const falling = [...rising].reverse();
  await publish('Sort rising here', 'higher-is-better', {
    E92000001: falling,
    [THIRD]: rising,
  });
  await publish('Sort falling here', 'higher-is-better', {
    E92000001: rising,
    [THIRD]: falling,
  });
  const names = async (
    sortAreaCode?: string,
    sort: 'trend-better' | 'period-desc' = 'trend-better',
  ) =>
    (
      await searchIndicators(publicDb, publishedViews, {
        query: 'Sort',
        topics: [],
        indicatorTypes: [],
        lifeStages: [],
        frameworks: [],
        populations: [],
        inequalities: [],
        displayGroups: [],
        areaCodes: [THIRD],
        sources: [],
        valueTypes: [],
        yearTypes: [],
        limit: 10,
        sort,
        sortAreaCode,
      })
    ).indicators.map(({ name }) => name);
  expect(await names(THIRD)).toEqual(['Sort rising here', 'Sort falling here']);
  expect(await names()).toEqual(['Sort falling here', 'Sort rising here']);
  await publish('Sort older here', 'higher-is-better', {
    E92000001: [...rising, 9, 9],
    [THIRD]: [1, 2],
  });
  expect((await names(THIRD, 'period-desc')).at(-1)).toBe('Sort older here');
  expect((await names(undefined, 'period-desc'))[0]).toBe('Sort older here');
});

it('matches years against the figures of the area searched', async () => {
  await publish('Years', 'higher-is-better', { E92000001: [1, 1, 1], [THIRD]: [null, 1] });
  const total = async (dataFromYear: number, areaCodes: string[]) =>
    (
      await searchIndicators(publicDb, publishedViews, {
        query: 'Years',
        topics: [],
        indicatorTypes: [],
        lifeStages: [],
        frameworks: [],
        populations: [],
        inequalities: [],
        displayGroups: [],
        areaCodes,
        sources: [],
        valueTypes: [],
        yearTypes: [],
        limit: 10,
        dataFromYear,
      })
    ).total;
  expect(await total(2020, [THIRD])).toBe(0);
  expect(await total(2021, [THIRD])).toBe(1);
  expect(await total(2022, [THIRD])).toBe(0);
  expect(await total(2022, [])).toBe(1);
});

it('offers an area only the filters its own indicators carry', async () => {
  await publish('Facets', 'higher-is-better', {
    E92000001: [1],
    [THIRD]: [1],
    [SUPPRESSED]: [null],
  });
  const valueTypes = async (areaCode: string) =>
    (await listIndicatorFacets(publicDb, publishedViews, [], [], areaCode)).valueTypes;
  expect(await valueTypes(THIRD)).toEqual(['Proportion']);
  expect(await valueTypes(SUPPRESSED)).toEqual([]);
});

it('ranks each sex against its own when no total is published', async () => {
  await publish('By sex', 'lower-is-better', inOrder(), { sexes: ['Male', 'Female'] });
  const { indicators } = await listIndicatorsOfInterest(publicDb, publishedViews, SECOND);
  const persistentSince = expect.objectContaining({ toDate: '2020-12-31' });
  const rank = { best: 2, worst: 19, areas: 20 };
  expect(indicators.filter(({ name }) => name === 'By sex')).toMatchObject([
    { sex: 'Female', value: 102, englandValue: 110, rank, persistentSince },
    { sex: 'Male', value: 2, englandValue: 10, rank, persistentSince },
  ]);
});

it('compares cumulative totals with those for the same dates', async () => {
  await publish('Cumulative', 'lower-is-better', inOrder(), {
    periodType: 'cumulative-quarter-2020-01-01',
  });
  expect(await named(FIRST, 'Cumulative')).toMatchObject({
    periodType: 'cumulative-quarter-2020-01-01',
    fromDate: '2020-01-01',
    toDate: '2024-12-31',
    englandValue: 10,
    rank: { best: 1, areas: 20 },
  });
});

it('is not persistent across a period the other areas have and it does not', async () => {
  const later = [9, 9, 9, 9, 9, 9];
  await publish('Gap', 'lower-is-better', {
    E92000001: later,
    ...Object.fromEntries(COUNCILS.map((code) => [code, later])),
    [FIRST]: [1, 1, 1, 1, null, 1],
  });
  expect(await named(FIRST, 'Gap')).toMatchObject({ rank: { best: 1 }, persistentSince: null });
});

it('gives no standing where every area ties', async () => {
  await publish('Level', 'lower-is-better', {
    E92000001: [10],
    ...Object.fromEntries(COUNCILS.map((code) => [code, [5]])),
  });
  expect(await named(FIRST, 'Level')).toMatchObject({ rank: null, persistentSince: null });
});

it('still ranks three-year figures when its type also has newer annual ones', async () => {
  const id = await publish('Rolling', 'lower-is-better', inOrder(), { years: 3 });
  const [existing] = await database.db
    .select()
    .from(observation)
    .where(eq(observation.indicatorId, id))
    .limit(1);
  if (!existing) throw new Error('Rolling fixture missing');
  await database.db.insert(observation).values(
    COUNCILS.map((code) => ({
      indicatorId: id,
      areaId: areaIds.get(code) as string,
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      value: 10,
      dimensionKey: '',
      uploadBatchId: existing.uploadBatchId as string,
    })),
  );
  expect(await named(FIRST, 'Rolling')).toMatchObject({
    fromDate: '2022-01-01',
    toDate: '2024-12-31',
    rank: { best: 1 },
  });
});

it("counts England's indicators only where it has a value", async () => {
  const before = await getAreaTrendSummary(publicDb, publishedViews, 'E92000001');
  await publish('England suppressed', 'lower-is-better', {
    E92000001: [null, null],
    [FIRST]: [1, 2],
  });
  const after = await getAreaTrendSummary(publicDb, publishedViews, 'E92000001');
  expect(after.total).toBe(before.total);
});
