import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { replaceObservationSeries } from '../../internal-read-models/src/observation-series.ts';
import type { Database } from './client.ts';
import { searchIndicators } from './indicator-repository.ts';
import { listIndicatorsOfInterest } from './indicators-of-interest.ts';
import {
  area,
  areaType,
  IMPORTED_INDICATOR_TEAM_ID,
  indicator,
  indicatorVersion,
  observation,
  publishedViews,
  SYSTEM_USER_IDS,
  uploadBatch,
  valueType,
} from './schema/index.ts';
import { getAreaTrendSummary } from './scope-trends.ts';
import { apiLogin, createTestDb, type TestDb } from './testing.ts';

const COUNCILS = Array.from({ length: 20 }, (_, index) => `E1000${String(index).padStart(4, '0')}`);
const [FIRST = '', SECOND = '', THIRD = ''] = COUNCILS;
const REGION = 'E12000001';
let database: TestDb;
let publicDb: Database;
const areaIds = new Map<string, string>();

beforeAll(async () => {
  database = await createTestDb();
  publicDb = database.connectDb({ login: apiLogin('public_api') });
  const [type] = await database.db
    .insert(areaType)
    .values({ name: 'Any', hierarchyType: 'Administrative' })
    .returning();
  if (!type) throw new Error('Area type fixture missing');
  const areas = await database.db
    .insert(area)
    .values(
      ['E92000001', REGION, ...COUNCILS].map((code) => ({
        code,
        name: code,
        areaTypeId: type.id,
      })),
    )
    .returning();
  for (const { code, id } of areas) areaIds.set(code, id);
});

afterAll(async () => {
  await database.drop();
});

/** Publishes yearly values from 2020, by area code, with intervals 0.5 either side. */
async function publish(
  name: string,
  polarity: 'higher-is-better' | 'lower-is-better' | 'no-polarity',
  values: Record<string, (number | null)[]>,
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
  await db.insert(observation).values(
    Object.entries(values).flatMap(([code, series]) =>
      series.map((value, index) => ({
        indicatorId: identity.id,
        areaId: areaIds.get(code) as string,
        fromDate: `${2020 + index}-01-01`,
        toDate: `${2020 + index}-12-31`,
        value,
        // A proportion's trend is worked out from its count and denominator.
        count: value === null ? null : value * 100,
        denominator: 10000,
        lowerCi95: value === null ? null : value - 0.5,
        upperCi95: value === null ? null : value + 0.5,
        dimensionKey: '',
        uploadBatchId: batch.id,
      })),
    ),
  );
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

it('is not persistent after one period outside the tenth, or with fewer than five', async () => {
  await publish('Lapsed', 'lower-is-better', inOrder({ [FIRST]: [1, 1, 15, 1, 1] }));
  await publish('Short', 'lower-is-better', inOrder({ [FIRST]: [null, 1, 1, 1, 1] }));
  for (const name of ['Lapsed', 'Short'])
    expect(await named(FIRST, name)).toMatchObject({
      rank: { best: 1 },
      persistentSince: null,
    });
});

it('does not rank an area whose figures are older than England’s', async () => {
  await publish('Late', 'lower-is-better', inOrder({ [FIRST]: [1, 1, 1, 1] }));
  expect(await named(FIRST, 'Late')).toMatchObject({ toDate: '2023-12-31', rank: null });
});

it('shares a place between ties', async () => {
  await publish('Tied', 'lower-is-better', inOrder({ [SECOND]: [1, 1, 1, 1, 1] }));
  expect(await named(FIRST, 'Tied')).toMatchObject({ rank: { best: 1 } });
  expect(await named(SECOND, 'Tied')).toMatchObject({ rank: { best: 1 } });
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
  await publish('No value here', 'lower-is-better', { E92000001: [1], [REGION]: [null] });
  expect(await getAreaTrendSummary(publicDb, publishedViews, REGION)).toMatchObject({
    total: 1,
    unavailable: 1,
  });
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
  const names = async (trendAreaCode?: string) =>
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
        sort: 'trend-better',
        trendAreaCode,
      })
    ).indicators.map(({ name }) => name);
  expect(await names(THIRD)).toEqual(['Sort rising here', 'Sort falling here']);
  expect(await names()).toEqual(['Sort falling here', 'Sort rising here']);
});
