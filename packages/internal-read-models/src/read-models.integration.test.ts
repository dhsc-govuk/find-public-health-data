import { type Database, schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import { observationPeriodType, seriesTrend } from '@fphd/utils/observation-series';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type ReadModelRebuildEvent,
  rebuildReadModelTables,
  refreshIndicatorReadModels,
  type Transaction,
} from './read-models.ts';
import { createLightTestDb, indicatorsInEveryReadModel } from './testing.ts';

/** Thrown to roll a transaction back once the test has read what it wrote. */
class RolledBack extends Error {}

/**
 * How many indicators stay published in the light copy. Five keeps the indicators the refresh
 * tests pick by position (the first three and the last two) distinct from one another.
 */
const LIGHT_INDICATOR_COUNT = 5;

let testDb: TestDb;
let db: Database;
/** For the rebuild and refresh tests, so a whole rebuild stays quick; see `createLightTestDb`. */
let lightTestDb: TestDb | undefined;
let lightDb: Database;

beforeAll(async () => {
  testDb = await createTestDb({ template: 'seeded' });
  db = testDb.db;
});

afterAll(async () => {
  await testDb.drop();
});

// A hook of its own, so each copy waits for the copy lock within its own timeout.
beforeAll(async () => {
  lightTestDb = await createLightTestDb(LIGHT_INDICATOR_COUNT);
  lightDb = lightTestDb.db;
});

afterAll(async () => {
  // Unset if the copy failed, so the setup error reports on its own.
  await lightTestDb?.drop();
});

/** The indicator's read-model rows, each as JSON text, in a stable order. */
async function readModelRowsOf(executor: Database | Transaction, indicatorId: string) {
  const rows = (await executor.execute(sql`
    SELECT 'available_data' AS model, to_jsonb(r)::text AS row
    FROM available_data r WHERE r.indicator_id = ${indicatorId}
    UNION ALL
    SELECT 'observation_range', to_jsonb(r)::text
    FROM observation_range r WHERE r.indicator_id = ${indicatorId}
    UNION ALL
    SELECT 'observation_series', to_jsonb(r)::text
    FROM observation_series r WHERE r.indicator_id = ${indicatorId}
    UNION ALL
    SELECT 'observation_series_batch', to_jsonb(r)::text
    FROM observation_series_batch r WHERE r.indicator_id = ${indicatorId}
    ORDER BY model, row
  `)) as unknown as { model: string; row: string }[];
  return rows.map(({ model, row }) => `${model} ${row}`);
}

/** What a whole rebuild would leave for the indicator, read inside it and rolled back. */
async function rowsAfterWholeRebuild(database: Database, indicatorId: string) {
  let rows: string[] = [];
  await expect(
    database.transaction(async (tx) => {
      await rebuildReadModelTables(tx);
      rows = await readModelRowsOf(tx, indicatorId);
      throw new RolledBack();
    }),
  ).rejects.toBeInstanceOf(RolledBack);
  return rows;
}

/** The database's indicators that `indicatorsInEveryReadModel` names, by id. */
async function seededIndicatorIds(database: Database): Promise<string[]> {
  const rows = (await database.execute(
    sql`${indicatorsInEveryReadModel} ORDER BY id`,
  )) as unknown as { id: string }[];
  return rows.map(({ id }) => id);
}

/**
 * Adds a published observation for the indicator in a year no seeded row reaches, in an area its
 * read models group by, so a rebuild or refresh adds rows for it.
 */
async function publishNewObservation(database: Database, indicatorId: string): Promise<void> {
  const inserted = (await database.execute(sql`
    INSERT INTO observation
      (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
    SELECT ${indicatorId}, a.id, '2099-01-01', '2099-12-31', 1, v.upload_batch_id, ''
    FROM current_published_version cpv
    JOIN indicator_version v ON v.id = cpv.id
    CROSS JOIN (
      SELECT a.id FROM published.area a
      JOIN published.area_type at ON at.id = a.area_type_id
      WHERE at.display_group IS NOT NULL
      ORDER BY a.id LIMIT 1
    ) a
    WHERE cpv.indicator_id = ${indicatorId}
    RETURNING id
  `)) as unknown as { id: string }[];
  if (inserted.length !== 1) throw new Error(`published no observation for ${indicatorId}`);
}

/** Sessions in this test's database waiting on a table lock. */
async function tableLockWaiters(database: Database): Promise<number> {
  const [row] = (await database.execute(sql`
    SELECT count(*)::int AS waiting FROM pg_stat_activity
    WHERE wait_event_type = 'Lock' AND wait_event = 'relation'
      AND datname = current_database()
  `)) as unknown as { waiting: number }[];
  return row?.waiting ?? 0;
}

describe('rebuildReadModelTables progress', () => {
  it('reports each indicator as it starts, each table it writes and when it is done', async () => {
    const events: ReadModelRebuildEvent[] = [];
    await expect(
      lightDb.transaction(async (tx) => {
        await rebuildReadModelTables(tx, (event) => events.push(event));
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);

    const [first] = events;
    if (first?.state !== 'started') throw new Error('Expected the first event to start one');
    const steps = events
      .filter(({ indicatorId }) => indicatorId === first.indicatorId)
      .map((event) => (event.state === 'table' ? event.table : event.state));
    expect(steps).toEqual([
      'started',
      'available_data',
      'observation_range',
      'observation_series',
      'observation_series_batch',
      'complete',
    ]);
    const started = events.filter((event) => event.state === 'started');
    expect(started.map(({ position }) => position)).toEqual(started.map((_, index) => index + 1));
    expect(started.every(({ total }) => total === started.length)).toBe(true);
    expect(started.every(({ shortId }) => Number.isInteger(shortId))).toBe(true);
  });
});

describe('refreshIndicatorReadModels', () => {
  it("leaves the indicator's rows as a whole rebuild would", async () => {
    const [indicatorId] = await seededIndicatorIds(lightDb);
    if (indicatorId === undefined) throw new Error('The seed holds no indicator with read models');
    await publishNewObservation(lightDb, indicatorId);
    const before = await readModelRowsOf(lightDb, indicatorId);
    const expected = await rowsAfterWholeRebuild(lightDb, indicatorId);

    await lightDb.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));

    const after = await readModelRowsOf(lightDb, indicatorId);
    expect(after).toEqual(expected);
    expect(after).not.toEqual(before);
  });

  it("leaves another indicator's rows alone, even ones a rebuild would change", async () => {
    const [, indicatorId, otherId] = await seededIndicatorIds(lightDb);
    if (indicatorId === undefined || otherId === undefined) {
      throw new Error('The seed holds too few indicators with read models');
    }
    await publishNewObservation(lightDb, otherId);
    const otherBefore = await readModelRowsOf(lightDb, otherId);
    expect(await rowsAfterWholeRebuild(lightDb, otherId)).not.toEqual(otherBefore);

    await lightDb.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));

    expect(await readModelRowsOf(lightDb, otherId)).toEqual(otherBefore);
  });

  it('leaves an indicator with nothing published with no rows', async () => {
    const [created] = (await lightDb.execute(
      sql`INSERT INTO indicator (team_id) VALUES (${schema.IMPORTED_INDICATOR_TEAM_ID}) RETURNING id`,
    )) as unknown as { id: string }[];
    if (created === undefined) throw new Error('inserted no indicator');
    const indicatorId = created.id;
    await lightDb.execute(sql`
      INSERT INTO available_data (indicator_id, area_type_id, area_type_name, area_count)
      VALUES (${indicatorId}, uuidv7(), 'Stale', 1)
    `);
    await lightDb.execute(sql`
      INSERT INTO observation_range
        (indicator_id, display_group, from_date, to_date, segment, min, max)
      VALUES (${indicatorId}, 'Stale', '2099-01-01', '2099-12-31', '', 1, 1)
    `);
    await lightDb.execute(sql`
      INSERT INTO observation_series_batch (upload_batch_id, indicator_id, trend)
      VALUES (uuidv7(), ${indicatorId}, '{"annual":true,"run":0,"runHasCountEqualToDenominator":false,"points":[]}')
    `);

    await lightDb.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));

    expect(await readModelRowsOf(lightDb, indicatorId)).toEqual([]);
  });

  it('rolls back every model if a refresh fails between phases', async () => {
    const indicatorId = (await seededIndicatorIds(lightDb)).at(-2);
    if (!indicatorId) throw new Error('Expected a seeded indicator');
    const before = await readModelRowsOf(lightDb, indicatorId);
    await publishNewObservation(lightDb, indicatorId);

    await expect(
      lightDb.transaction((tx) =>
        refreshIndicatorReadModels(tx, indicatorId, ({ table }) => {
          if (table === 'observation_range') throw new RolledBack();
        }),
      ),
    ).rejects.toBeInstanceOf(RolledBack);

    expect(await readModelRowsOf(lightDb, indicatorId)).toEqual(before);
  });

  it('serializes the same indicator while another indicator can commit', async () => {
    const [indicatorId, otherId] = await seededIndicatorIds(lightDb);
    if (!indicatorId || !otherId) throw new Error('Expected two seeded indicators');
    const expected = await rowsAfterWholeRebuild(lightDb, indicatorId);
    let rebuilt: () => void = () => {};
    let release: () => void = () => {};
    const rebuilding = new Promise<void>((resolve) => {
      rebuilt = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = lightDb.transaction(async (tx) => {
      await refreshIndicatorReadModels(tx, indicatorId);
      rebuilt();
      await released;
    });
    await rebuilding;
    const second = lightDb.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));
    try {
      await expect
        .poll(
          async () => {
            const [row] = await lightDb.execute<{ waiting: number }>(sql`
            SELECT count(*)::int AS waiting FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND query LIKE 'select "id" from "indicator"%'
          `);
            return row?.waiting;
          },
          { timeout: 10_000 },
        )
        .toBe(1);
      await expect(
        lightDb.transaction((tx) => refreshIndicatorReadModels(tx, otherId)),
      ).resolves.toBeUndefined();
    } finally {
      release();
      await Promise.all([first, second]);
    }
    expect(await readModelRowsOf(lightDb, indicatorId)).toEqual(expected);
  });

  it('waits for a whole rebuild in progress, then commits', async () => {
    const indicatorId = (await seededIndicatorIds(lightDb)).at(-1);
    if (indicatorId === undefined) throw new Error('The seed holds no indicator with read models');
    await publishNewObservation(lightDb, indicatorId);

    // The rows a whole rebuild leaves are read inside the rebuild the refresh waits for, so the
    // test runs one whole rebuild, the slowest step here, instead of two.
    let expected: string[] = [];
    let rebuilt: () => void = () => {};
    let release: () => void = () => {};
    const rebuilding = new Promise<void>((resolve) => {
      rebuilt = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rebuild = lightDb.transaction(async (tx) => {
      await rebuildReadModelTables(tx);
      expected = await readModelRowsOf(tx, indicatorId);
      rebuilt();
      await released;
    });
    await rebuilding;
    const refresh = lightDb.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));
    try {
      await expect.poll(() => tableLockWaiters(lightDb), { timeout: 10_000 }).toBe(1);
    } finally {
      release();
    }

    await expect(rebuild).resolves.toBeUndefined();
    await expect(refresh).resolves.toBeUndefined();
    expect(await readModelRowsOf(lightDb, indicatorId)).toEqual(expected);
  });
});

describe('observation_range distributions', () => {
  it('orders quartiles and quintile cutoffs within each range, with cutoffs from five values', async () => {
    const rows = (await db.execute(sql`
      SELECT
        count(*)::int AS ranges,
        count(*) FILTER (WHERE quintile_cutoffs IS NOT NULL)::int AS with_cutoffs,
        count(*) FILTER (WHERE NOT (
          p25 BETWEEN min AND max AND p75 BETWEEN p25 AND max
          AND (quintile_cutoffs IS NULL OR (
            cardinality(quintile_cutoffs) = 4
            AND min <= quintile_cutoffs[1]
            AND quintile_cutoffs[1] <= quintile_cutoffs[2]
            AND quintile_cutoffs[2] <= quintile_cutoffs[3]
            AND quintile_cutoffs[3] <= quintile_cutoffs[4]
            AND quintile_cutoffs[4] <= max
          ))
        ))::int AS disordered
      FROM observation_range
    `)) as unknown as { ranges: number; with_cutoffs: number; disordered: number }[];
    expect(rows[0]?.ranges).toBeGreaterThan(0);
    expect(rows[0]?.with_cutoffs).toBeGreaterThan(0);
    expect(rows[0]?.disordered).toBe(0);
  });

  it('places each cutoff at the last value before the next fifth', async () => {
    const [indicatorId] = await seededIndicatorIds(db);
    if (indicatorId === undefined) throw new Error('The seed holds no indicator with read models');
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`DELETE FROM observation WHERE indicator_id = ${indicatorId}`);
        await tx.execute(sql`
        INSERT INTO observation
          (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
        SELECT ${indicatorId}, a.id, '2099-01-01', '2099-12-31', a.value, v.upload_batch_id, ''
        FROM current_published_version cpv
        JOIN indicator_version v ON v.id = cpv.id
        CROSS JOIN (
          SELECT a.id, row_number() OVER (ORDER BY a.id) * 10 AS value
          FROM published.area a
          JOIN published.area_type at ON at.id = a.area_type_id
          WHERE at.display_group = (
            SELECT display_group FROM published.area_type
            WHERE display_group IS NOT NULL ORDER BY display_group LIMIT 1
          )
          ORDER BY a.id LIMIT 7
        ) a
        WHERE cpv.indicator_id = ${indicatorId}
      `);
        await refreshIndicatorReadModels(tx, indicatorId);
        const ranges = (await tx.execute(sql`
        SELECT min, max, p25, p75, quintile_cutoffs AS cutoffs FROM observation_range
        WHERE indicator_id = ${indicatorId}
      `)) as unknown as { min: number; max: number; p25: number; p75: number; cutoffs: number[] }[];
        // Seven values 10..70: ranks ceil(7 × 0.2) = 2, 3, 5 and 6.
        expect(ranges).toEqual([{ min: 10, max: 70, p25: 25, p75: 55, cutoffs: [20, 30, 50, 60] }]);
        throw new RolledBack();
      })
      .catch((error: unknown) => {
        if (!(error instanceof RolledBack)) throw error;
      });
  });
});

it.each([92026, 92033])(
  'caches seed indicator %i as five-year academic periods',
  async (shortId) => {
    const rows = await db
      .select({ periodType: schema.observationSeries.periodType })
      .from(schema.observationSeries)
      .innerJoin(schema.indicator, eq(schema.indicator.id, schema.observationSeries.indicatorId))
      .where(eq(schema.indicator.shortId, shortId));
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map(({ periodType }) => periodType))).toEqual(new Set(['all']));
  },
);

it.each([false, true])(
  'refreshes distinct month, year and day histories with sexed=%s',
  async (sexed) => {
    await expect(
      db.transaction(async (tx) => {
        const [published] = await tx
          .select({
            indicatorId: schema.currentPublishedVersion.indicatorId,
            uploadBatchId: schema.indicatorVersion.uploadBatchId,
          })
          .from(schema.currentPublishedVersion)
          .innerJoin(
            schema.indicatorVersion,
            eq(schema.indicatorVersion.id, schema.currentPublishedVersion.id),
          )
          .where(sql`${schema.indicatorVersion.uploadBatchId} is not null`)
          .limit(1);
        const [england] = await tx
          .select({ id: schema.area.id })
          .from(schema.area)
          .where(eq(schema.area.code, 'E92000001'));
        const [female] = await tx
          .select({ id: schema.dimensionValue.id, typeId: schema.dimensionValue.dimensionTypeId })
          .from(schema.dimensionValue)
          .innerJoin(
            schema.dimensionType,
            eq(schema.dimensionType.id, schema.dimensionValue.dimensionTypeId),
          )
          .where(
            and(eq(schema.dimensionType.name, 'Sex'), eq(schema.dimensionValue.name, 'Female')),
          );
        if (!published?.uploadBatchId || !england || !female)
          throw new Error('Missing seeded series fixtures');
        const { indicatorId, uploadBatchId } = published;
        await tx
          .delete(schema.observation)
          .where(eq(schema.observation.uploadBatchId, uploadBatchId));
        const trendFields = (value: number, index: number) => ({
          // A missing count stops the run at index 3; a count equal to its denominator sits
          // inside the run only for the sexed series.
          count: index === 3 ? null : index === 1 || (sexed && index === 5) ? 1000000 : value * 10,
          denominator: 1000000,
          lowerCi95: value - 0.5,
          upperCi95: value + 0.5,
        });
        const rows = await tx
          .insert(schema.observation)
          .values([
            ...[1, 3].flatMap((months) =>
              Array.from({ length: 10 }, (_, index) => ({
                indicatorId,
                uploadBatchId,
                areaId: england.id,
                dimensionKey: sexed ? female.id : '',
                fromDate: `2050-${String(index + 1).padStart(2, '0')}-01`,
                toDate: new Date(Date.UTC(2050, index + months, 0)).toISOString().slice(0, 10),
                value: months * 10 + index,
                ...trendFields(months * 10 + index, index),
              })),
            ),
            ...[3, 5, 7].flatMap((years) =>
              Array.from({ length: 10 }, (_, index) => ({
                indicatorId,
                uploadBatchId,
                areaId: england.id,
                dimensionKey: sexed ? female.id : '',
                fromDate: `${2050 + index}-09-01`,
                toDate: `${2050 + index + years}-08-31`,
                value: years * 100 + index,
                ...trendFields(years * 100 + index, index),
              })),
            ),
            ...[500, 550].flatMap((days) =>
              Array.from({ length: 10 }, (_, index) => ({
                indicatorId,
                uploadBatchId,
                areaId: england.id,
                dimensionKey: sexed ? female.id : '',
                fromDate: `${2050 + index}-09-01`,
                toDate: new Date(Date.parse(`${2050 + index}-09-01`) + (days - 1) * 86_400_000)
                  .toISOString()
                  .slice(0, 10),
                value: days * 100 + index,
                ...trendFields(days * 100 + index, index),
              })),
            ),
          ])
          .returning();
        if (sexed)
          await tx.insert(schema.observationDimension).values(
            rows.map(({ id }) => ({
              observationId: id,
              dimensionTypeId: female.typeId,
              dimensionValueId: female.id,
            })),
          );
        if (sexed) {
          const [male] = await tx
            .select()
            .from(schema.dimensionValue)
            .where(
              and(
                eq(schema.dimensionValue.dimensionTypeId, female.typeId),
                eq(schema.dimensionValue.name, 'Male'),
              ),
            );
          if (!male) throw new Error('Missing male fixture');
          await tx.insert(schema.observation).values({
            indicatorId,
            uploadBatchId,
            areaId: england.id,
            dimensionKey: male.id,
            fromDate: '2050-01-01',
            toDate: '2050-12-31',
            value: 1,
          });
        }
        await refreshIndicatorReadModels(tx, indicatorId);
        const cached = await tx
          .select()
          .from(schema.observationSeries)
          .where(
            and(
              eq(schema.observationSeries.indicatorId, indicatorId),
              eq(schema.observationSeries.sex, sexed ? 'Female' : ''),
            ),
          );
        expect(cached.map(({ periodType }) => periodType).sort()).toEqual(
          sexed
            ? ['1-month', '3-month', '3-year', '5-year', '500-day', '550-day', '7-year', 'all']
            : ['all'],
        );
        const expectedTrend = (periodType: string) =>
          seriesTrend(
            rows
              .filter((point) => observationPeriodType(point) === periodType)
              .sort(
                (a, b) => a.fromDate.localeCompare(b.fromDate) || a.toDate.localeCompare(b.toDate),
              ),
          );
        for (const periodType of [
          '1-month',
          '3-month',
          '3-year',
          '5-year',
          '7-year',
          '500-day',
          '550-day',
        ]) {
          const summary = expectedTrend(periodType);
          // The month-long periods start a month apart; every other period a year apart, so
          // its run reaches back to the missing count.
          const monthly = periodType.endsWith('-month');
          expect(summary).toMatchObject(
            monthly
              ? { annual: false, run: 1 }
              : { annual: false, run: 6, runHasCountEqualToDenominator: sexed },
          );
          expect(summary.points.map(({ value }) => value)).toEqual(
            rows
              .filter((point) => observationPeriodType(point) === periodType)
              .slice(monthly ? -1 : -5)
              .map(({ value }) => value),
          );
          if (sexed)
            expect(cached.find((row) => row.periodType === periodType)?.trend).toEqual(summary);
        }
        for (const years of sexed ? [3, 5, 7] : []) {
          const row = cached.find(({ periodType }) => periodType === `${years}-year`);
          expect(row?.sparklineObservationIds).toHaveLength(8);
          expect(row?.trend).toEqual(expectedTrend(`${years}-year`));
          expect(row?.variants.map(({ sex, periodType }) => ({ sex, periodType }))).toEqual(
            expect.arrayContaining([
              ...[1, 3].map((months) => ({ sex: 'Female', periodType: `${months}-month` })),
              ...[3, 5, 7].map((length) => ({ sex: 'Female', periodType: `${length}-year` })),
              ...[500, 550].map((days) => ({ sex: 'Female', periodType: `${days}-day` })),
              { sex: 'Male', periodType: '1-year' },
            ]),
          );
          expect(row?.variants).toHaveLength(8);
          const points = await tx
            .select({ fromDate: schema.observation.fromDate, toDate: schema.observation.toDate })
            .from(schema.observation)
            .where(inArray(schema.observation.id, row?.recentObservationIds ?? []));
          expect(points).toHaveLength(5);
          for (const point of points)
            expect(Number(point.toDate.slice(0, 4)) - Number(point.fromDate.slice(0, 4))).toBe(
              years,
            );
        }
        for (const months of sexed ? [1, 3] : []) {
          const row = cached.find(({ periodType }) => periodType === `${months}-month`);
          expect(row?.sparklineObservationIds).toHaveLength(8);
          expect(row?.trend).toEqual(expectedTrend(`${months}-month`));
          const points = await tx
            .select()
            .from(schema.observation)
            .where(inArray(schema.observation.id, row?.recentObservationIds ?? []));
          expect(points).toHaveLength(5);
          for (const point of points) expect(observationPeriodType(point)).toBe(`${months}-month`);
        }
        for (const days of sexed ? [500, 550] : []) {
          const row = cached.find(({ periodType }) => periodType === `${days}-day`);
          expect(row?.trend).toEqual(expectedTrend(`${days}-day`));
          const points = await tx
            .select()
            .from(schema.observation)
            .where(inArray(schema.observation.id, row?.recentObservationIds ?? []));
          expect(points).toHaveLength(5);
          for (const point of points)
            expect((Date.parse(point.toDate) - Date.parse(point.fromDate)) / 86_400_000 + 1).toBe(
              days,
            );
        }
        const allRows = await tx
          .select()
          .from(schema.observationSeries)
          .where(eq(schema.observationSeries.indicatorId, indicatorId));
        for (const row of allRows.filter(({ periodType }) => !sexed || periodType !== 'all'))
          expect(row.variants).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ sex: row.sex, periodType: row.periodType }),
            ]),
          );
        if (sexed)
          expect(
            allRows
              .filter(({ sex }) => sex === 'Male')
              .map(({ periodType }) => periodType)
              .sort(),
          ).toEqual(['1-year', 'all']);
        const [batch] = await tx
          .select()
          .from(schema.observationSeriesBatch)
          .where(eq(schema.observationSeriesBatch.indicatorId, indicatorId));
        expect(batch?.trend).toEqual(expectedTrend('7-year'));
        if (!sexed)
          expect(cached.find(({ periodType }) => periodType === 'all')?.trend).toEqual(
            expectedTrend('7-year'),
          );
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  },
);
describe('observation_series', () => {
  it('stores the latest period of every published observation on the batch row, with or without a value', async () => {
    const [indicatorId] = await seededIndicatorIds(db);
    if (indicatorId === undefined) throw new Error('The seed holds no indicator with read models');
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`
          INSERT INTO observation
            (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
          SELECT ${indicatorId}, o.area_id, '2099-01-01', '2099-12-31', NULL, o.upload_batch_id, ''
          FROM observation o
          JOIN current_published_version cpv ON cpv.indicator_id = o.indicator_id
          JOIN indicator_version v ON v.id = cpv.id AND v.upload_batch_id = o.upload_batch_id
          WHERE o.indicator_id = ${indicatorId}
          ORDER BY o.id LIMIT 1
        `);
        await refreshIndicatorReadModels(tx, indicatorId);
        const [batch] = (await tx.execute(sql`
          SELECT latest_period::text FROM published.observation_series_batch
          WHERE indicator_id = ${indicatorId}
        `)) as unknown as { latest_period: string | null }[];
        expect(batch?.latest_period).toBe('2099-12-31');
        throw new RolledBack();
      }),
    ).rejects.toBeInstanceOf(RolledBack);
  });

  it('stores the widest age as the headline, even when a band in it has more points', async () => {
    const [indicatorId] = await seededIndicatorIds(db);
    if (indicatorId === undefined) throw new Error('The seed holds no indicator with read models');
    const [area] = (await db.execute(sql`
      SELECT a.id FROM published.area a
      JOIN published.area_type at ON at.id = a.area_type_id
      WHERE at.display_group IS NOT NULL
        AND NOT EXISTS (
          SELECT FROM observation o WHERE o.indicator_id = ${indicatorId} AND o.area_id = a.id
        )
      ORDER BY a.id LIMIT 1
    `)) as unknown as { id: string }[];
    const ages = (await db.execute(sql`
      SELECT v.name, v.id::text AS id FROM dimension_value_age_range r
      JOIN dimension_value v ON v.id = r.id
      WHERE v.name IN ('18-74 yrs', '70-74 yrs')
    `)) as unknown as { name: string; id: string }[];
    const ageId = (name: string) => ages.find((age) => age.name === `${name} yrs`)?.id;
    if (!area || !ageId('18-74') || !ageId('70-74')) throw new Error('Age fixtures missing');
    await db.execute(sql`
      INSERT INTO observation
        (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
      SELECT ${indicatorId}, ${area.id}, make_date(year, 1, 1), make_date(year, 12, 31), 1,
        v.upload_batch_id, age.key
      FROM current_published_version cpv
      JOIN indicator_version v ON v.id = cpv.id
      CROSS JOIN (VALUES (${ageId('18-74')}, 2097), (${ageId('70-74')}, 2096),
        (${ageId('70-74')}, 2097)) age(key, year)
      WHERE cpv.indicator_id = ${indicatorId}
    `);

    await db.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));

    const series = (await db.execute(sql`
      SELECT DISTINCT dimension_key FROM observation_series
      WHERE indicator_id = ${indicatorId} AND area_id = ${area.id}
    `)) as unknown as { dimension_key: string }[];
    expect(series).toEqual([{ dimension_key: ageId('18-74') }]);
  });

  it('keeps the widest age when its newest period is suppressed', async () => {
    const [, , , indicatorId] = await seededIndicatorIds(db);
    if (indicatorId === undefined) throw new Error('The seed holds too few indicators');
    const [area] = (await db.execute(sql`
      SELECT a.id FROM published.area a
      JOIN published.area_type at ON at.id = a.area_type_id
      WHERE at.display_group IS NOT NULL
        AND NOT EXISTS (
          SELECT FROM observation o WHERE o.indicator_id = ${indicatorId} AND o.area_id = a.id
        )
      ORDER BY a.id LIMIT 1
    `)) as unknown as { id: string }[];
    const ages = (await db.execute(sql`
      SELECT v.name, v.id::text AS id FROM dimension_value_age_range r
      JOIN dimension_value v ON v.id = r.id
      WHERE v.name IN ('18-74 yrs', '70-74 yrs')
    `)) as unknown as { name: string; id: string }[];
    const ageId = (name: string) => ages.find((age) => age.name === `${name} yrs`)?.id;
    if (!area || !ageId('18-74') || !ageId('70-74')) throw new Error('Age fixtures missing');
    await db.execute(sql`
      INSERT INTO observation
        (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
      SELECT ${indicatorId}, ${area.id}, make_date(year, 1, 1), make_date(year, 12, 31), value,
        v.upload_batch_id, point.key
      FROM current_published_version cpv
      JOIN indicator_version v ON v.id = cpv.id
      CROSS JOIN (VALUES (${ageId('18-74')}, 2096, 1), (${ageId('18-74')}, 2097, NULL),
        (${ageId('70-74')}, 2096, 1), (${ageId('70-74')}, 2097, 0)) point(key, year, value)
      WHERE cpv.indicator_id = ${indicatorId}
    `);

    await db.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));

    const series = (await db.execute(sql`
      SELECT DISTINCT dimension_key FROM observation_series
      WHERE indicator_id = ${indicatorId} AND area_id = ${area.id}
    `)) as unknown as { dimension_key: string }[];
    expect(series).toEqual([{ dimension_key: ageId('18-74') }]);
  });

  it('stores the series with the newest period, even over one with fewer dimensions', async () => {
    const [, indicatorId] = await seededIndicatorIds(db);
    if (indicatorId === undefined) throw new Error('The seed holds too few indicators');
    const [area] = (await db.execute(sql`
      SELECT a.id FROM published.area a
      JOIN published.area_type at ON at.id = a.area_type_id
      WHERE at.display_group IS NOT NULL
        AND NOT EXISTS (
          SELECT FROM observation o WHERE o.indicator_id = ${indicatorId} AND o.area_id = a.id
        )
      ORDER BY a.id LIMIT 1
    `)) as unknown as { id: string }[];
    const [band] = (await db.execute(sql`
      SELECT r.id::text AS id FROM dimension_value_age_range r
      JOIN dimension_value v ON v.id = r.id
      WHERE v.name = '18-74 yrs' LIMIT 1
    `)) as unknown as { id: string }[];
    if (!area || !band) throw new Error('Fixtures missing');
    await db.execute(sql`
      INSERT INTO observation
        (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
      SELECT ${indicatorId}, ${area.id}, make_date(year, 1, 1), make_date(year, 12, 31), value,
        v.upload_batch_id, point.key
      FROM current_published_version cpv
      JOIN indicator_version v ON v.id = cpv.id
      CROSS JOIN (VALUES ('', 2095, 1), ('', 2096, 1), (${band.id}, 2097, 1)) point(key, year, value)
      WHERE cpv.indicator_id = ${indicatorId}
    `);

    await db.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));

    const series = (await db.execute(sql`
      SELECT DISTINCT dimension_key FROM observation_series
      WHERE indicator_id = ${indicatorId} AND area_id = ${area.id}
    `)) as unknown as { dimension_key: string }[];
    expect(series).toEqual([{ dimension_key: band.id }]);
  });

  it('keeps the total over a newer breakdown by a dimension other than age', async () => {
    const [, , indicatorId] = await seededIndicatorIds(db);
    if (indicatorId === undefined) throw new Error('The seed holds too few indicators');
    const [area] = (await db.execute(sql`
      SELECT a.id FROM published.area a
      JOIN published.area_type at ON at.id = a.area_type_id
      WHERE at.display_group IS NOT NULL
        AND NOT EXISTS (
          SELECT FROM observation o WHERE o.indicator_id = ${indicatorId} AND o.area_id = a.id
        )
      ORDER BY a.id LIMIT 1
    `)) as unknown as { id: string }[];
    const [breakdown] = (await db.execute(sql`
      SELECT v.id::text AS id FROM dimension_value v
      JOIN dimension_type t ON t.id = v.dimension_type_id
      WHERE t.name NOT IN ('Age', 'Sex')
      ORDER BY v.id LIMIT 1
    `)) as unknown as { id: string }[];
    if (!area || !breakdown) throw new Error('Fixtures missing');
    await db.execute(sql`
      INSERT INTO observation
        (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
      SELECT ${indicatorId}, ${area.id}, make_date(year, 1, 1), make_date(year, 12, 31), 1,
        v.upload_batch_id, point.key
      FROM current_published_version cpv
      JOIN indicator_version v ON v.id = cpv.id
      CROSS JOIN (VALUES ('', 2096), (${breakdown.id}, 2097)) point(key, year)
      WHERE cpv.indicator_id = ${indicatorId}
    `);

    await db.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));

    const series = (await db.execute(sql`
      SELECT DISTINCT dimension_key FROM observation_series
      WHERE indicator_id = ${indicatorId} AND area_id = ${area.id}
    `)) as unknown as { dimension_key: string }[];
    expect(series).toEqual([{ dimension_key: '' }]);
  });
});
