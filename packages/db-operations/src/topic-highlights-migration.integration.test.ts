import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrateBefore, migrateThrough } from './testing.ts';

const { IMPORTED_INDICATOR_TEAM_ID, SYSTEM_USER_IDS } = schema;

const MIGRATION = '0126_topic-highlights';
const ACTOR = SYSTEM_USER_IDS.coreDataImport;
const DIABETES_ID = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8';

/** The short ids of the indicators Diabetes highlights, as the public view shows them. */
async function highlightedShortIds(sql: postgres.Sql): Promise<number[]> {
  const rows = await sql<{ short_id: number }[]>`
    SELECT i.short_id
    FROM published.topic_highlight h
    JOIN indicator i ON i.id = h.indicator_id
    WHERE h.topic_id = ${DIABETES_ID}
    ORDER BY i.short_id
  `;
  return rows.map(({ short_id }) => short_id);
}

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;
  let sql: postgres.Sql;

  /** An indicator with a published version, and the topic on that version or only on a draft. */
  async function indicatorNumbered(shortId: number, diabetesOn: 'published' | 'draft' | 'none') {
    const [identity] = await sql<{ id: string }[]>`
      INSERT INTO indicator (short_id, team_id) VALUES (${shortId}, ${IMPORTED_INDICATOR_TEAM_ID})
      RETURNING id
    `;
    if (!identity) throw new Error('Indicator fixture missing');
    const version = async (status: 'published' | 'draft') => {
      const [row] = await sql<{ id: string }[]>`
        INSERT INTO indicator_version
          (indicator_id, name, slug, status, published_at, created_by, updated_by)
        VALUES (
          ${identity.id}, ${`Indicator ${shortId}`}, ${`indicator-${shortId}-${status}`},
          ${status}, CASE WHEN ${status} = 'published' THEN now() END, ${ACTOR}, ${ACTOR}
        )
        RETURNING id
      `;
      if (!row) throw new Error('Version fixture missing');
      return row.id;
    };
    const publishedId = await version('published');
    if (diabetesOn === 'none') return;
    const linkedId = diabetesOn === 'published' ? publishedId : await version('draft');
    await sql`
      INSERT INTO indicator_version_topic (indicator_version_id, topic_id)
      VALUES (${linkedId}, ${DIABETES_ID})
    `;
  }

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    sql = testDb.sql;
    await migrateBefore(sql, MIGRATION);

    await sql`
      INSERT INTO topic (id, slug, title, description, published_at, created_by, updated_by)
      VALUES (${DIABETES_ID}, 'diabetes', 'Diabetes', 'About diabetes.', now(), ${ACTOR}, ${ACTOR})
    `;
    // Two of the four listed in code have the topic on their published version. One has it only
    // on an open update, one doesn't have it at all, and an unlisted indicator has it.
    await indicatorNumbered(241, 'published');
    await indicatorNumbered(94262, 'published');
    await indicatorNumbered(93995, 'draft');
    await indicatorNumbered(94273, 'none');
    await indicatorNumbered(108, 'published');

    await migrateThrough(sql, MIGRATION);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("highlights each of Diabetes's listed indicators that its published version tags", async () => {
    expect(await highlightedShortIds(sql)).toEqual([241, 94262]);
  });
});

describe('the seed', () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'seeded' });
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('highlights the Diabetes indicators it holds, as any baseline it loads does', async () => {
    expect(await highlightedShortIds(testDb.sql)).toEqual([241, 93995]);
  });
});
