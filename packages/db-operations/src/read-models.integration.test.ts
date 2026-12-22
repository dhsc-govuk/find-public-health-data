import { readFileSync } from 'node:fs';

import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import { READ_MODEL_TABLES } from '@fphd/internal-read-models';
import { createLightTestDb } from '@fphd/internal-read-models/testing';
import { OBSERVATION_SERIES_VERSION } from '@fphd/utils/observation-series';
import { eq, sql as fragment, getTableColumns, inArray } from 'drizzle-orm';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { countUnusableSeries, rebuildReadModels } from './read-models.ts';

const { IMPORTED_INDICATOR_TEAM_ID, SYSTEM_USER_IDS } = schema;

const ACTOR = SYSTEM_USER_IDS.pholioMigration;

const MISSING_UUID = '00000000-0000-0000-0000-000000000000';

// The only seeded indicator with a Fingertips target: MMR vaccination coverage, one dose, aged 2.
const MMR_ONE_DOSE_AGED_2 = 30309;

let testDb: TestDb;
let sql: postgres.Sql;

beforeAll(async () => {
  testDb = await createTestDb({ template: 'seeded' });
  sql = testDb.sql;
});

afterAll(async () => {
  await testDb.drop();
});

describe('bridge/registry schema', () => {
  it('holds the seeded indicators', async () => {
    const rows = await sql`SELECT count(*)::int AS count FROM indicator`;
    expect(rows[0]?.count).toBe(14);
  });

  it('puts every seeded indicator in the Fingertips team', async () => {
    const rows = await sql<{ teamId: string }[]>`
      SELECT DISTINCT team_id AS "teamId" FROM indicator
    `;
    expect(rows).toEqual([{ teamId: IMPORTED_INDICATOR_TEAM_ID }]);
  });

  it("credits every seeded version and batch to an import's system user", async () => {
    const rows = await sql<{ actor: string }[]>`
      SELECT created_by AS actor FROM indicator_version
      UNION SELECT updated_by FROM indicator_version
      UNION SELECT uploaded_by FROM upload_batch
      ORDER BY actor
    `;
    expect(rows.map(({ actor }) => actor)).toEqual([SYSTEM_USER_IDS.pholioMigration]);
  });

  it('locks every seeded published version', async () => {
    const rows = await sql`
      SELECT status, is_locked AS "isLocked", count(*)::int AS count
      FROM indicator_version GROUP BY status, is_locked
    `;
    expect(rows).toEqual([{ status: 'published', isLocked: true, count: 14 }]);
  });

  it('holds observations for every seeded indicator', async () => {
    const orphaned = await sql`
      SELECT i.id FROM indicator i
      WHERE NOT EXISTS (SELECT 1 FROM observation o WHERE o.indicator_id = i.id)
    `;
    expect(orphaned).toHaveLength(0);
  });

  it('gives the seeded indicator with a Fingertips target that target as its policy goal', async () => {
    const goals = await sql`
      SELECT i.short_id AS "shortId", v.has_goal_benchmark AS "hasGoalBenchmark", g.position,
        g.lower_comparison AS "lowerComparison", g.lower_value AS "lowerValue",
        g.upper_comparison AS "upperComparison", g.upper_value AS "upperValue", g.polarity
      FROM indicator_version_goal g
      JOIN indicator_version v ON v.id = g.indicator_version_id
      JOIN indicator i ON i.id = v.indicator_id
    `;
    expect(goals).toEqual([
      {
        shortId: MMR_ONE_DOSE_AGED_2,
        hasGoalBenchmark: true,
        position: 0,
        lowerComparison: 'less-than',
        lowerValue: 90,
        upperComparison: 'more-than-or-equal',
        upperValue: 95,
        polarity: 'higher-is-better',
      },
    ]);
  });

  it('generates time-ordered uuidv7 ids by default', async () => {
    const rows = await sql`
      INSERT INTO value_type (name, position) VALUES ('integration-test-value-type', 0)
      RETURNING id
    `;
    const id = rows[0]?.id as string;
    await sql`DELETE FROM value_type WHERE id = ${id}`;
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('rejects an observation referencing an unknown indicator', async () => {
    await expect(sql`
      INSERT INTO observation
        (indicator_id, area_id, from_date, to_date, upload_batch_id, dimension_key)
      SELECT ${MISSING_UUID}, a.id, '2024-01-01', '2024-12-31', ub.id, ''
      FROM area a, upload_batch ub LIMIT 1
    `).rejects.toMatchObject({ code: '23503' });
  });

  it('rejects a dimension type outside the permitted classes', async () => {
    await expect(sql`
      INSERT INTO dimension_type (name, dimension_class)
      VALUES ('integration-test-bogus', 'bogus')
    `).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects a second value of the same dimension type on one observation', async () => {
    const failed = sql.begin(async (tx) => {
      const rows = await tx`
        SELECT od.observation_id, od.dimension_type_id, dv.id AS other_value
        FROM observation_dimension od
        JOIN dimension_value dv
          ON dv.dimension_type_id = od.dimension_type_id AND dv.id <> od.dimension_value_id
        LIMIT 1
      `;
      const target = rows[0];
      await tx`
        INSERT INTO observation_dimension (observation_id, dimension_value_id, dimension_type_id)
        VALUES (${target?.observation_id}, ${target?.other_value}, ${target?.dimension_type_id})
      `;
    });
    await expect(failed).rejects.toMatchObject({ code: '23505' });
  });

  it('rejects an observation whose batch belongs to another indicator', async () => {
    const failed = sql.begin(async (tx) => {
      const rows = await tx`
        SELECT o.indicator_id, o.area_id, ub.id AS other_batch
        FROM observation o
        JOIN upload_batch ub ON ub.indicator_id <> o.indicator_id
        LIMIT 1
      `;
      const target = rows[0];
      await tx`
        INSERT INTO observation
          (indicator_id, area_id, from_date, to_date, upload_batch_id, dimension_key)
        VALUES
          (${target?.indicator_id}, ${target?.area_id}, '2024-01-01', '2024-12-31',
           ${target?.other_batch}, '')
      `;
    });
    await expect(failed).rejects.toMatchObject({ code: '23503' });
  });

  it('rejects an observation period ending before it starts', async () => {
    const failed = sql.begin(async (tx) => {
      const rows = await tx`
        SELECT ub.indicator_id, ub.id AS batch, (SELECT id FROM area LIMIT 1) AS area_id
        FROM upload_batch ub
        LIMIT 1
      `;
      const target = rows[0];
      await tx`
        INSERT INTO observation
          (indicator_id, area_id, from_date, to_date, upload_batch_id, dimension_key)
        VALUES
          (${target?.indicator_id}, ${target?.area_id}, '2024-12-31', '2024-01-01',
           ${target?.batch}, '')
      `;
    });
    await expect(failed).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects overlapping validity ranges for one area code', async () => {
    const failed = sql.begin(async (tx) => {
      const areaTypes = await tx`SELECT id FROM area_type LIMIT 1`;
      const areaTypeId = areaTypes[0]?.id;
      await tx`
        INSERT INTO area (code, name, area_type_id, valid_from, valid_to)
        VALUES ('ITEST1', 'overlap a', ${areaTypeId}, '2020-01-01', NULL)
      `;
      await tx`
        INSERT INTO area (code, name, area_type_id, valid_from, valid_to)
        VALUES ('ITEST1', 'overlap b', ${areaTypeId}, '2022-01-01', NULL)
      `;
    });
    await expect(failed).rejects.toMatchObject({ code: '23P01' });
  });
});

describe('a whole read-model rebuild', () => {
  // A whole rebuild over the full seed takes close to a minute on CI, against a 60 s timeout, so
  // these tests use a copy that keeps five indicators published. Those five hold observations in
  // four of the seed's five display groups, and the fifth is the smallest with observations split
  // by more than one dimension, which the parity check's segments need. published.observation leaves
  // out the copy's drafts, so the migration query sees the same five indicators as the rebuild.
  let lightDb: TestDb | undefined;
  let lightSql: postgres.Sql;

  beforeAll(async () => {
    lightDb = await createLightTestDb(5);
    lightSql = lightDb.sql;
  });

  afterAll(async () => {
    // Unset if the copy failed, so the setup error reports on its own.
    await lightDb?.drop();
  });

  it('rebuilds populated read models', async () => {
    await rebuildReadModels(lightSql);
    for (const table of READ_MODEL_TABLES) {
      const rows = await lightSql.unsafe(`SELECT count(*)::int AS count FROM "${table}"`);
      expect(Number(rows[0]?.count), table).toBeGreaterThan(0);
    }
  });

  it('produces the same observation ranges as the migration query without start cutoffs', async () => {
    await lightSql`UPDATE indicator_version SET published_from = NULL`;
    await rebuildReadModels(lightSql);
    const journal = JSON.parse(
      readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'),
    ) as { entries: { tag: string }[] };
    const insert = journal.entries
      .slice()
      .reverse()
      .flatMap(({ tag }) =>
        readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), 'utf8').split(
          '--> statement-breakpoint',
        ),
      )
      .find((statement) => /INSERT INTO ["']?observation_range["']?\s/i.test(statement));
    if (!insert) throw new Error('No observation-range migration insert found');

    await lightSql.begin(async (tx) => {
      await tx`CREATE TEMP TABLE migration_observation_range (LIKE observation_range INCLUDING ALL) ON COMMIT DROP`;
      await tx.unsafe(
        insert.replace(
          /INSERT INTO ["']?observation_range["']?/i,
          'INSERT INTO migration_observation_range',
        ),
      );
      const [migrated] = await tx`SELECT count(*)::int AS count FROM migration_observation_range`;
      expect(migrated?.count).toBeGreaterThan(0);
      // A segment of two or more dimension values, so the check covers how they are joined.
      const [joined] = await tx`
        SELECT count(*)::int AS count FROM migration_observation_range WHERE segment LIKE '%|%'
      `;
      expect(joined?.count).toBeGreaterThan(0);
      const differences = await tx`
        (SELECT * FROM observation_range EXCEPT ALL SELECT * FROM migration_observation_range)
        UNION ALL
        (SELECT * FROM migration_observation_range EXCEPT ALL SELECT * FROM observation_range)
      `;
      expect(differences).toHaveLength(0);
    });
  });
});

describe('the read-model rebuild', () => {
  // Its own database, since these tests add a draft and stop a rebuild part way. Each test here runs
  // a whole rebuild, so the copy keeps only two indicators published, the most the tests need.
  let draftDb: TestDb;
  let draftSql: postgres.Sql;

  beforeAll(async () => {
    draftDb = await createLightTestDb(2);
    draftSql = draftDb.sql;
  });

  afterAll(async () => {
    await draftDb.drop();
  });

  it("leaves a draft's rows out of every read model", async () => {
    const [published] = await draftSql<{ id: string; indicatorId: string }[]>`
      SELECT cpv.id, cpv.indicator_id AS "indicatorId"
      FROM current_published_version cpv
      JOIN available_data ad ON ad.indicator_id = cpv.indicator_id
      LIMIT 1
    `;
    if (!published) throw new Error('The seed holds no indicator with published data');
    const [draft] = await draftSql<{ id: string }[]>`
      INSERT INTO indicator_version (indicator_id, status, name, slug, created_by, updated_by)
      SELECT indicator_id, 'draft', name, slug, ${ACTOR}::uuid, ${ACTOR}::uuid
      FROM indicator_version WHERE id = ${published.id}
      RETURNING id
    `;
    const [batch] = await draftSql<{ id: string }[]>`
      INSERT INTO upload_batch (indicator_id, indicator_version_id, original_filename, uploaded_by)
      VALUES (${published.indicatorId}, ${draft?.id ?? ''}, 'draft.csv', ${ACTOR})
      RETURNING id
    `;
    await draftSql`UPDATE indicator_version SET upload_batch_id = ${batch?.id ?? ''} WHERE id = ${draft?.id ?? ''}`;
    // A row for every area type, in a year no published row reaches.
    await draftSql`
      INSERT INTO observation
        (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
      SELECT DISTINCT ON (a.area_type_id)
             ${published.indicatorId}::uuid, a.id, '2099-01-01'::date, '2099-12-31'::date,
             -1, ${batch?.id ?? ''}::uuid, ''
      FROM area a
      ORDER BY a.area_type_id, a.id
    `;
    // And one with a dimension value.
    const [dimensioned] = await draftSql<{ id: string }[]>`
      WITH dv AS (
        SELECT dv.id, dv.dimension_type_id FROM dimension_value dv ORDER BY dv.id LIMIT 1
      ),
      o AS (
        INSERT INTO observation
          (indicator_id, area_id, from_date, to_date, value, upload_batch_id, dimension_key)
        SELECT ${published.indicatorId}, a.id, '2099-01-01', '2099-12-31', -1, ${batch?.id ?? ''},
               dv.id::text
        FROM (SELECT id FROM area ORDER BY id LIMIT 1) a, dv
        RETURNING id
      )
      INSERT INTO observation_dimension (observation_id, dimension_value_id, dimension_type_id)
      SELECT o.id, dv.id, dv.dimension_type_id FROM o, dv
      RETURNING dimension_value_id AS id
    `;
    if (!dimensioned) throw new Error('The seed holds no dimension values');

    await rebuildReadModels(draftSql);

    const leaked = await draftSql`
      SELECT 'observation_range' AS model FROM observation_range
        WHERE indicator_id = ${published.indicatorId} AND from_date = '2099-01-01'
      UNION ALL SELECT 'available_data' FROM available_data ad
        WHERE ad.indicator_id = ${published.indicatorId}
          AND NOT EXISTS (
            SELECT 1 FROM published.observation o JOIN area a ON a.id = o.area_id
            WHERE o.indicator_id = ad.indicator_id AND a.area_type_id = ad.area_type_id
          )
    `;
    expect(leaked).toEqual([]);
  });

  it('keeps completed indicators committed when the job stops', async () => {
    const db = draftDb.db;
    const { currentPublishedVersion } = schema;
    const [first, second] = await db
      .select({ id: currentPublishedVersion.indicatorId })
      .from(currentPublishedVersion)
      .orderBy(currentPublishedVersion.indicatorId)
      .limit(2);
    if (!first || !second) throw new Error('Expected two published indicators');
    const rowsOf = async (id: string) => {
      const rows = await Promise.all(
        [
          schema.availableData,
          schema.observationRange,
          schema.observationSeries,
          schema.observationSeriesBatch,
        ].map((table) => db.select().from(table).where(eq(table.indicatorId, id))),
      );
      return rows.flatMap((rows) => rows.map((row) => JSON.stringify(row))).sort();
    };
    const firstBefore = await rowsOf(first.id);
    const secondBefore = await rowsOf(second.id);
    await db
      .update(schema.availableData)
      .set({ areaCount: -1 })
      .where(inArray(schema.availableData.indicatorId, [first.id, second.id]));
    const secondStale = await rowsOf(second.id);
    const stopped = new Error('Job stopped');

    // The rebuild visits every indicator in id order, including the ones the light copy made
    // drafts, so the job stops once the first published indicator is done, before the second.
    await expect(
      rebuildReadModels(draftSql, (progress) => {
        if (progress.indicatorId !== first.id) return;
        expect(progress.timings.map(({ table }) => table)).toEqual([
          'available_data',
          'observation_range',
          'observation_series',
          'observation_series_batch',
        ]);
        throw stopped;
      }),
    ).rejects.toBe(stopped);

    expect(await rowsOf(first.id)).toEqual(firstBefore);
    expect(await rowsOf(second.id)).toEqual(secondStale);
    expect(secondStale).not.toEqual(secondBefore);
    await rebuildReadModels(draftSql);
    expect(await rowsOf(second.id)).toEqual(secondBefore);
  });

  it('clears the count of published indicators whose stored series cannot be used', async () => {
    const db = draftDb.db;
    const { currentPublishedVersion, observationSeriesBatch } = schema;
    expect(await countUnusableSeries(draftSql)).toMatchObject({ otherVersion: 0, missing: 0 });
    const [first, second] = await db
      .select({ id: currentPublishedVersion.indicatorId })
      .from(currentPublishedVersion)
      .orderBy(currentPublishedVersion.indicatorId);
    if (!first || !second) throw new Error('Expected two published indicators');

    await db
      .update(observationSeriesBatch)
      .set({ version: OBSERVATION_SERIES_VERSION - 1 })
      .where(eq(observationSeriesBatch.indicatorId, first.id));
    await db
      .delete(observationSeriesBatch)
      .where(eq(observationSeriesBatch.indicatorId, second.id));
    expect(await countUnusableSeries(draftSql)).toMatchObject({ otherVersion: 1, missing: 1 });

    await rebuildReadModels(draftSql);
    expect(await countUnusableSeries(draftSql)).toMatchObject({ otherVersion: 0, missing: 0 });
  });

  it('removes stale rows whose indicator no longer exists', async () => {
    const db = draftDb.db;
    await db.insert(schema.availableData).values({
      indicatorId: MISSING_UUID,
      areaTypeId: fragment`uuidv7()`,
      areaTypeName: 'Stale',
      areaCount: 1,
    });
    await db.insert(schema.observationRange).values({
      indicatorId: MISSING_UUID,
      displayGroup: 'Stale',
      fromDate: '2099-01-01',
      toDate: '2099-12-31',
      segment: '',
      min: 1,
      max: 1,
    });
    await db.insert(schema.observationSeriesBatch).values({
      uploadBatchId: fragment`uuidv7()`,
      indicatorId: MISSING_UUID,
    });
    await db.insert(schema.observationSeries).select(
      db
        .select({
          ...getTableColumns(schema.observationSeries),
          uploadBatchId: fragment<string>`uuidv7()`.as('upload_batch_id'),
          indicatorId: fragment<string>`${MISSING_UUID}::uuid`.as('indicator_id'),
        })
        .from(schema.observationSeries)
        .limit(1),
    );

    await rebuildReadModels(draftSql);

    for (const table of [
      schema.availableData,
      schema.observationRange,
      schema.observationSeries,
      schema.observationSeriesBatch,
    ]) {
      const rows = await db.select().from(table).where(eq(table.indicatorId, MISSING_UUID));
      expect(rows).toHaveLength(0);
    }
  });
});

// Explicit timeout: the template copy in the body queues behind the copy lock, like the beforeAll
// copies the raised hookTimeout covers.
it('counts no unusable series in a new database', async () => {
  const empty = await createTestDb();
  try {
    expect(await countUnusableSeries(empty.sql)).toMatchObject({ otherVersion: 0, missing: 0 });
  } finally {
    await empty.drop();
  }
}, 60_000);
