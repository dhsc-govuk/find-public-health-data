import {
  headlineSeries,
  observationPeriodLength,
  observationPeriodType,
  observationSegmentKey,
  seriesTrend,
} from '@fphd/utils/observation-series';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { dimensionKeyOrder, headlineOrder } from './headline-order.ts';
import {
  observationPeriodSql,
  periodLengthSql,
  trendSummarySql,
} from './observation-series-sql.ts';
import { dimensionType, dimensionValue, observation } from './schema/index.ts';
import { createTestDb, type TestDb } from './testing.ts';

let database: TestDb;
beforeAll(async () => {
  database = await createTestDb();
});
afterAll(async () => {
  await database.drop();
});

it('matches the JavaScript key including the input order of values with the same type', async () => {
  const db = database.db;
  const types = await db
    .insert(dimensionType)
    .values([
      { name: 'Z type', dimensionClass: 'core' },
      { name: 'A type', dimensionClass: 'core' },
    ])
    .returning();
  const first = types[0];
  const second = types[1];
  if (!first || !second) throw new Error('Expected dimension types');
  const values = await db
    .insert(dimensionValue)
    .values([
      { dimensionTypeId: first.id, name: 'Z value' },
      { dimensionTypeId: second.id, name: 'A value' },
      { dimensionTypeId: second.id, name: 'Z value' },
    ])
    .returning();
  for (const ordered of [values, [...values].reverse()]) {
    const order = dimensionKeyOrder(sql`${ordered.map(({ id }) => id).join(',')}`, {
      dimensionValue,
      dimensionType,
    });
    const [row] = await db
      .select({ key: sql<string>`${order}` })
      .from(sql`(values (1)) fixture(id)`);
    expect(row?.key).toBe(
      observationSegmentKey({
        fromDate: '2024-01-01',
        toDate: '2024-12-31',
        dimensions: ordered.map((value) => ({
          type: types.find(({ id }) => id === value.dimensionTypeId)?.name ?? '',
          value: value.name,
        })),
      }),
    );
  }
});

it('matches cumulative period identities and lengths in JavaScript at every quarterly endpoint', async () => {
  for (let quarter = 1; quarter <= 20; quarter++) {
    const point = {
      fromDate: '2022-04-01',
      toDate: new Date(Date.UTC(2022, 3 + quarter * 3, 0)).toISOString().slice(0, 10),
      periodType: 'cumulative-quarter-2022-04-01' as const,
    };
    const type = observationPeriodSql(
      sql`${point.fromDate}::date`,
      sql`${point.toDate}::date`,
      sql`${point.periodType}::text`,
    );
    const [row] = await database.db
      .select({
        type,
        length: periodLengthSql(type, sql`${point.fromDate}::date`, sql`${point.toDate}::date`),
      })
      .from(sql`(values (1)) fixture(id)`);
    expect(row?.type).toBe(observationPeriodType(point));
    expect(Number(row?.length)).toBe(observationPeriodLength(point));
    expect(Number(row?.length)).toBe(
      (Date.parse(point.toDate) - Date.parse(point.fromDate)) / 86_400_000 + 1,
    );
  }
});

it('elects the longer cumulative series over tied annual data like JavaScript', async () => {
  const points = [
    ...['2023-03-31', '2027-03-31'].map((toDate) => ({
      fromDate: '2022-04-01',
      toDate,
      periodType: 'cumulative-quarter-2022-04-01' as const,
      dimensions: [{ type: 'Sex', value: 'Female' }],
    })),
    ...[2022, 2026].map((year) => ({
      fromDate: `${year}-04-01`,
      toDate: `${year + 1}-03-31`,
      periodType: '1-year' as const,
      dimensions: [{ type: 'Sex', value: 'Male' }],
    })),
  ];
  const values = points.map(
    (point) => sql`(${point.fromDate}::date, ${point.toDate}::date,
      ${point.periodType}::text, ${observationSegmentKey(point)}::text)`,
  );
  const rows = await database.db
    .select({ key: sql<string>`dimension_key` })
    .from(sql`(values ${sql.join(values, sql`, `)})
      fixture(from_date, to_date, period_type, dimension_key)`)
    .groupBy(sql`dimension_key`, sql`period_type`)
    .orderBy(
      ...headlineOrder({
        otherDimensions: sql`1::integer`,
        dimensions: sql`1::integer`,
        ageOpen: sql`-1::integer`,
        ageSpan: sql`0::integer`,
        latestPeriod: sql`max(to_date)`,
        length: sql`count(*)`,
        periodLength: sql`max(${periodLengthSql(sql`period_type`, sql`from_date`, sql`to_date`)})`,
        firstPoint: sql`min(from_date::text || ':' || to_date::text)`,
      }),
      sql`dimension_key COLLATE "C"`,
    );
  expect(rows[0]?.key).toBe('Sex:Female');
  expect(headlineSeries(points).map(observationSegmentKey)).toEqual([rows[0]?.key, rows[0]?.key]);
});

it('summarises an empty group like an empty history', async () => {
  const [row] = await database.db
    .select({
      trend: trendSummarySql({
        ...observation,
        periodType: observationPeriodSql(observation.fromDate, observation.toDate),
      }),
    })
    .from(observation)
    .where(sql`false`);

  expect(row?.trend).toEqual(seriesTrend([]));
});
