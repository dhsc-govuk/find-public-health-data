import { TEAM_GROUP_IDS, TEAM_IDS, TEST_PUBLISHERS_GROUP_ID } from '@fphd/auth';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateBefore, migrateThrough } from './testing.ts';

const MIGRATION = '0114_link-test-teams';

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;
  let sql: postgres.Sql;

  beforeEach(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    sql = testDb.sql;
    await migrateBefore(sql, MIGRATION);
  });

  afterEach(async () => {
    await testDb?.drop();
  });

  function teams() {
    return sql<{ id: string; entra_group_id: string | null; parent_group_id: string | null }[]>`
      SELECT id, entra_group_id, parent_group_id FROM team ORDER BY name
    `;
  }

  it('links Teams A, B and C to the test teams in Test publishers, and leaves Fingertips', async () => {
    await migrateThrough(sql, MIGRATION);

    expect(await teams()).toEqual([
      { id: TEAM_IDS.fingertips, entra_group_id: null, parent_group_id: null },
      {
        id: TEAM_IDS.teamA,
        entra_group_id: TEAM_GROUP_IDS.teamA,
        parent_group_id: TEST_PUBLISHERS_GROUP_ID,
      },
      {
        id: TEAM_IDS.teamB,
        entra_group_id: TEAM_GROUP_IDS.teamB,
        parent_group_id: TEST_PUBLISHERS_GROUP_ID,
      },
      {
        id: TEAM_IDS.teamC,
        entra_group_id: TEAM_GROUP_IDS.teamC,
        parent_group_id: TEST_PUBLISHERS_GROUP_ID,
      },
    ]);
  });

  it('leaves a test team unlinked when a sign-in already added a row for its group', async () => {
    await sql`
      INSERT INTO team (name, entra_group_id, type, parent_group_id)
      VALUES ('Team A', ${TEAM_GROUP_IDS.teamA}, 'publishing', ${TEST_PUBLISHERS_GROUP_ID})
    `;

    await migrateThrough(sql, MIGRATION);

    const [teamA] = await sql<{ entra_group_id: string | null }[]>`
      SELECT entra_group_id FROM team WHERE id = ${TEAM_IDS.teamA}
    `;
    expect(teamA?.entra_group_id).toBeNull();
  });
});
