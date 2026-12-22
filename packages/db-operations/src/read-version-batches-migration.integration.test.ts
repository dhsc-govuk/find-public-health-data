import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migrateBefore, migrateThrough } from './testing.ts';

const { IMPORTED_INDICATOR_TEAM_ID, SYSTEM_USER_IDS } = schema;

const MIGRATION = '0133_read-version-batches';
const ACTOR = SYSTEM_USER_IDS.pholioMigration;

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;
  let sql: postgres.Sql;

  /** A version of a new indicator, with this many batches uploaded to it. */
  async function insertVersion(
    status: 'published' | 'draft',
    batches: number,
    db: postgres.Sql | postgres.TransactionSql = sql,
  ) {
    const [indicator] = await db<{ id: string }[]>`
      INSERT INTO indicator (team_id) VALUES (${IMPORTED_INDICATOR_TEAM_ID}) RETURNING id`;
    const indicatorId = indicator?.id ?? '';
    const [version] = await db<{ id: string }[]>`
      INSERT INTO indicator_version
        (indicator_id, status, published_at, name, slug, created_by, updated_by)
      VALUES (${indicatorId}, ${status}, ${status === 'published' ? '2026-02-01T00:00:00Z' : null},
        'Migrated', ${`migrated-${indicatorId}`}, ${ACTOR}, ${ACTOR})
      RETURNING id`;
    const versionId = version?.id ?? '';
    const uploaded = await db<{ id: string }[]>`
      INSERT INTO upload_batch (indicator_id, indicator_version_id, original_filename, uploaded_by)
      SELECT ${indicatorId}, ${versionId}, 'data.csv', ${ACTOR} FROM generate_series(1, ${batches})
      RETURNING id`;
    return { indicatorId, versionId, batchIds: uploaded.map(({ id }) => id) };
  }

  async function pointAt(
    versionId: string,
    batchId: string | undefined,
    db: postgres.Sql | postgres.TransactionSql = sql,
  ) {
    await db`
      UPDATE indicator_version SET upload_batch_id = ${batchId ?? null} WHERE id = ${versionId}`;
  }

  async function list({ versionId, indicatorId }: Inserted, batchIds: string[]) {
    for (const [position, batchId] of batchIds.entries()) {
      await sql`
        INSERT INTO indicator_version_batch
          (indicator_version_id, position, upload_batch_id, indicator_id)
        VALUES (${versionId}, ${position}, ${batchId}, ${indicatorId})`;
    }
  }

  async function listOf({ versionId }: Inserted) {
    const rows = await sql<{ id: string }[]>`
      SELECT upload_batch_id AS id FROM indicator_version_batch
      WHERE indicator_version_id = ${versionId} ORDER BY position`;
    return rows.map(({ id }) => id);
  }

  type Inserted = Awaited<ReturnType<typeof insertVersion>>;
  let publishedWithout: Inserted;
  let draftWithout: Inserted;
  let outOfDate: Inserted;
  let emptied: Inserted;
  let correct: Inserted;
  let openedMeanwhile: Inserted;

  /** Runs the migration while another connection is part way through opening a draft with no list. */
  async function migrateWhileADraftOpens(): Promise<Inserted> {
    const writer = testDb.connect({ max: 1 });
    const observer = testDb.connect({ max: 1 });
    let migrating: Promise<void> | undefined;
    try {
      return await writer.begin(async (tx) => {
        const draft = await insertVersion('draft', 1, tx);
        await pointAt(draft.versionId, draft.batchIds[0], tx);
        migrating = migrateThrough(sql, MIGRATION);
        // The migration must be waiting for this transaction before it commits.
        await vi.waitFor(async () => {
          const [lock] = await observer<{ waiting: boolean }[]>`
            SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'indicator_version'::regclass
              AND mode = 'ShareRowExclusiveLock' AND NOT granted) AS waiting`;
          expect(lock?.waiting).toBe(true);
        });
        return draft;
      });
    } finally {
      await migrating;
      await Promise.all([writer.end(), observer.end()]);
    }
  }

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    sql = testDb.sql;
    await migrateBefore(sql, MIGRATION);

    publishedWithout = await insertVersion('published', 1);
    await pointAt(publishedWithout.versionId, publishedWithout.batchIds[0]);
    draftWithout = await insertVersion('draft', 1);
    await pointAt(draftWithout.versionId, draftWithout.batchIds[0]);
    outOfDate = await insertVersion('published', 2);
    await list(outOfDate, outOfDate.batchIds.slice(0, 1));
    await pointAt(outOfDate.versionId, outOfDate.batchIds[1]);
    emptied = await insertVersion('draft', 1);
    await list(emptied, emptied.batchIds);
    correct = await insertVersion('published', 2);
    await list(correct, correct.batchIds);
    await pointAt(correct.versionId, correct.batchIds[1]);

    openedMeanwhile = await migrateWhileADraftOpens();
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('gives a published version and a draft without a list one holding their batch', async () => {
    expect(await listOf(publishedWithout)).toEqual(publishedWithout.batchIds);
    expect(await listOf(draftWithout)).toEqual(draftWithout.batchIds);
  });

  it('gives a list to a draft that was being opened as it ran', async () => {
    expect(await listOf(openedMeanwhile)).toEqual(openedMeanwhile.batchIds);
  });

  it("replaces a list that does not end with the version's batch", async () => {
    expect(await listOf(outOfDate)).toEqual(outOfDate.batchIds.slice(1));
    expect(await listOf(emptied)).toEqual([]);
  });

  it("keeps a list that ends with the version's batch", async () => {
    expect(await listOf(correct)).toEqual(correct.batchIds);
  });
});
