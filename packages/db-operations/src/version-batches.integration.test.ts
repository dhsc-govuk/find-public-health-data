import { schema } from '@fphd/db';
import type { TestDb } from '@fphd/db/testing';
import { refreshIndicatorReadModels } from '@fphd/internal-read-models';
import { createLightTestDb } from '@fphd/internal-read-models/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ACTOR = schema.SYSTEM_USER_IDS.pholioMigration;
const NEW_VALUE = 987_654;

/**
 * An update that adds and changes rows spans two tables: its batch is in its version's list, and
 * the rows it replaces are recorded in observation_superseded. These tests follow one update from
 * draft to publication and back.
 */
describe('an update that adds and revises rows', () => {
  let testDb: TestDb;
  let sql: postgres.Sql;
  let indicatorId: string;
  let otherId: string;
  let publishedId: string;
  let draftId: string;
  let draftBatchId: string;
  /** The published row the update revises, and the row it revises it to. */
  let replacedId: string;
  let revisedId: string;
  let addedId: string;

  /** The ids of the observations a schema's views show for the indicator. */
  async function shownIn(db: postgres.Sql | postgres.TransactionSql, viewSchema: string) {
    const rows = await db<{ id: string }[]>`
      SELECT id FROM ${db(viewSchema)}.observation WHERE indicator_id = ${indicatorId} ORDER BY id`;
    return rows.map(({ id }) => id);
  }

  /** Everything public about the indicator that its data decides, read models included. */
  async function publicState() {
    await testDb.db.transaction((tx) => refreshIndicatorReadModels(tx, indicatorId));
    return {
      observations: await sql`
        SELECT * FROM published.observation WHERE indicator_id = ${indicatorId} ORDER BY id`,
      dimensions: await sql`
        SELECT d.* FROM published.observation_dimension d
        JOIN observation o ON o.id = d.observation_id
        WHERE o.indicator_id = ${indicatorId}
        ORDER BY d.observation_id, d.dimension_type_id`,
      notes: await sql`
        SELECT n.* FROM published.observation_note n JOIN observation o ON o.id = n.observation_id
        WHERE o.indicator_id = ${indicatorId} ORDER BY n.observation_id, n.note_type_id`,
      areas: await sql`
        SELECT * FROM available_data WHERE indicator_id = ${indicatorId} ORDER BY area_type_id`,
      ranges: await sql`
        SELECT * FROM observation_range WHERE indicator_id = ${indicatorId}
        ORDER BY display_group, from_date, to_date, segment`,
      series: await sql`
        SELECT * FROM observation_series WHERE indicator_id = ${indicatorId}
        ORDER BY area_id, sex, period_type`,
      seriesBatch: await sql`
        SELECT * FROM observation_series_batch WHERE indicator_id = ${indicatorId}`,
    };
  }

  function inPreview<T>(versionId: string, work: (tx: postgres.TransactionSql) => Promise<T>) {
    return sql.begin(async (tx) => {
      await tx`SELECT set_config('fphd.preview_version_id', ${versionId}, true)`;
      return work(tx);
    });
  }

  /** Copies a row into the update's batch, with a new value and any other dates given. */
  async function insertCopy(observationId: string, fromDate?: string, toDate?: string) {
    const [copy] = await sql<{ id: string }[]>`
      INSERT INTO observation (indicator_id, area_id, from_date, to_date, value, upload_batch_id,
        dimension_key, period_type, is_current_series)
      SELECT indicator_id, area_id, COALESCE(${fromDate ?? null}::date, from_date),
        COALESCE(${toDate ?? null}::date, to_date), ${NEW_VALUE}, ${draftBatchId},
        dimension_key, period_type, is_current_series
      FROM observation WHERE id = ${observationId}
      RETURNING id
    `;
    if (!copy) throw new Error('copied no observation');
    await sql`
      INSERT INTO observation_dimension (observation_id, dimension_value_id, dimension_type_id)
      SELECT ${copy.id}, dimension_value_id, dimension_type_id
      FROM observation_dimension WHERE observation_id = ${observationId}`;
    return copy.id;
  }

  beforeAll(async () => {
    testDb = await createLightTestDb(2);
    sql = testDb.sql;
    const published = await sql<{ id: string; indicatorId: string }[]>`
      SELECT id, indicator_id AS "indicatorId" FROM current_published_version ORDER BY indicator_id`;
    const [subject, other] = published;
    if (!subject || !other) throw new Error('Expected two published indicators');
    indicatorId = subject.indicatorId;
    publishedId = subject.id;
    otherId = other.indicatorId;

    const [draft] = await sql<{ id: string }[]>`
      INSERT INTO indicator_version
        (indicator_id, status, name, slug, published_from, created_by, updated_by)
      SELECT indicator_id, 'draft', name, slug, published_from, ${ACTOR}::uuid, ${ACTOR}::uuid
      FROM indicator_version WHERE id = ${publishedId}
      RETURNING id`;
    draftId = draft?.id ?? '';
    const [batch] = await sql<{ id: string }[]>`
      INSERT INTO upload_batch (indicator_id, indicator_version_id, original_filename, uploaded_by)
      VALUES (${indicatorId}, ${draftId}, 'update.csv', ${ACTOR})
      RETURNING id`;
    draftBatchId = batch?.id ?? '';
    await sql`
      INSERT INTO indicator_version_batch
        (indicator_version_id, position, upload_batch_id, indicator_id)
      SELECT ${draftId}::uuid, position, upload_batch_id, indicator_id
      FROM indicator_version_batch WHERE indicator_version_id = ${publishedId}
      UNION ALL SELECT ${draftId}::uuid, 1, ${draftBatchId}::uuid, ${indicatorId}::uuid`;
    await sql`UPDATE indicator_version SET upload_batch_id = ${draftBatchId} WHERE id = ${draftId}`;
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('stays hidden while it is a draft, shows once published, and can be undone', async () => {
    const before = await publicState();
    const [latest] = await sql<{ id: string }[]>`
      SELECT id FROM published.observation
      WHERE indicator_id = ${indicatorId} AND value IS NOT NULL
      ORDER BY to_date DESC, id LIMIT 1`;
    replacedId = latest?.id ?? '';
    revisedId = await insertCopy(replacedId);
    addedId = await insertCopy(replacedId, '2098-01-01', '2098-12-31');
    await sql`
      INSERT INTO observation_superseded (observation_id, superseded_by, change_type)
      VALUES (${replacedId}, ${draftBatchId}, 'revised')`;

    expect(await publicState()).toEqual(before);

    const oldIds = before.observations.map(({ id }) => id as string);
    const newIds = [...oldIds.filter((id) => id !== replacedId), revisedId, addedId].sort();
    expect(await inPreview(draftId, (tx) => shownIn(tx, 'preview'))).toEqual(newIds);
    const [other] = await sql<{ id: string }[]>`
      SELECT id FROM current_published_version WHERE indicator_id = ${otherId}`;
    expect(await inPreview(other?.id ?? '', (tx) => shownIn(tx, 'preview'))).toEqual(oldIds);

    await sql`
      UPDATE indicator_version SET status = 'published', published_at = now() WHERE id = ${draftId}`;
    const after = await publicState();
    expect(after.observations.map(({ id }) => id)).toEqual(newIds);
    expect(after.seriesBatch).toMatchObject([{ upload_batch_id: draftBatchId }]);
    expect(after.ranges).not.toEqual(before.ranges);
    expect(after.series).not.toEqual(before.series);

    // The app can't make an earlier version current again, so this changes the database directly.
    await sql`
      UPDATE indicator_version SET published_at = '2000-01-01T00:00:00Z' WHERE id = ${draftId}`;
    expect(await publicState()).toEqual(before);
  });

  it("isn't rebuilt from a list that does not end with the version's batch", async () => {
    const refreshed = testDb.db.transaction(async (tx) => {
      await tx.delete(schema.indicatorVersionBatch);
      await refreshIndicatorReadModels(tx, indicatorId);
    });

    await expect(refreshed).rejects.toThrow(/does not end with its batch/);
  });
});
