import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrateBefore, migrateThrough } from './testing.ts';

const { IMPORTED_INDICATOR_TEAM_ID, SYSTEM_USER_IDS } = schema;

const MIGRATION = '0132_indicator-version-batches';
const ACTOR = SYSTEM_USER_IDS.pholioMigration;

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;
  let sql: postgres.Sql;
  let indicatorId: string;
  let publishedId: string;
  let draftId: string;
  let publishedBatch: string;
  let draftBatch: string;

  async function insertVersion(status: 'published' | 'draft'): Promise<string> {
    const [version] = await sql<{ id: string }[]>`
      INSERT INTO indicator_version
        (indicator_id, status, published_at, name, slug, created_by, updated_by)
      VALUES (${indicatorId}, ${status}, ${status === 'published' ? '2026-02-01T00:00:00Z' : null},
        'Migrated indicator', 'migrated-indicator', ${ACTOR}, ${ACTOR})
      RETURNING id
    `;
    return version?.id ?? '';
  }

  /** A batch uploaded to the version, which then points at it. */
  async function uploadTo(versionId: string): Promise<string> {
    const [batch] = await sql<{ id: string }[]>`
      INSERT INTO upload_batch (indicator_id, indicator_version_id, original_filename, uploaded_by)
      VALUES (${indicatorId}, ${versionId}, 'data.csv', ${ACTOR})
      RETURNING id
    `;
    const batchId = batch?.id ?? '';
    await sql`UPDATE indicator_version SET upload_batch_id = ${batchId} WHERE id = ${versionId}`;
    return batchId;
  }

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    sql = testDb.sql;
    await migrateBefore(sql, MIGRATION);
    const [indicator] = await sql<{ id: string }[]>`
      INSERT INTO indicator (team_id) VALUES (${IMPORTED_INDICATOR_TEAM_ID}) RETURNING id
    `;
    indicatorId = indicator?.id ?? '';
    // Published with no data.
    await insertVersion('published');
    publishedId = await insertVersion('published');
    publishedBatch = await uploadTo(publishedId);
    draftId = await insertVersion('draft');
    draftBatch = await uploadTo(draftId);

    await migrateThrough(sql, MIGRATION);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('gives each published version with data a list holding only its batch', async () => {
    expect(
      await sql`
        SELECT indicator_version_id, position, upload_batch_id, indicator_id
        FROM indicator_version_batch`,
    ).toEqual([
      {
        indicator_version_id: publishedId,
        position: 0,
        upload_batch_id: publishedBatch,
        indicator_id: indicatorId,
      },
    ]);
  });

  // The app that runs until the deployment finishes replaces an upload this way.
  it("lets an app that doesn't know about the lists replace a draft's batch", async () => {
    const replacement = await uploadTo(draftId);

    await sql`DELETE FROM upload_batch WHERE id = ${draftBatch}`;

    expect(await sql`SELECT upload_batch_id FROM indicator_version WHERE id = ${draftId}`).toEqual([
      { upload_batch_id: replacement },
    ]);
  });
});
