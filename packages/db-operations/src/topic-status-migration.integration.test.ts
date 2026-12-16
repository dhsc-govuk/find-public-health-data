import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrateBefore, migrateThrough } from './testing.ts';

const { IMPORTED_INDICATOR_TEAM_ID, SYSTEM_USER_IDS } = schema;

const MIGRATION = '0124_topic-status';
const ACTOR = SYSTEM_USER_IDS.coreDataImport;

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;
  let sql: postgres.Sql;
  let topicId: string;
  let indicatorId: string;
  let createdAt: Date;

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    sql = testDb.sql;
    await migrateBefore(sql, MIGRATION);

    // A topic from before topics had a status, with a sub-topic, an old slug and a published
    // indicator placed in both, as every topic on the public site was.
    const [created] = await sql<{ id: string; created_at: Date }[]>`
      INSERT INTO topic (slug, title, description, created_by, updated_by)
      VALUES ('older', 'Older', 'From before.', ${ACTOR}, ${ACTOR})
      RETURNING id, created_at
    `;
    if (!created) throw new Error('Topic fixture missing');
    topicId = created.id;
    createdAt = created.created_at;
    await sql`INSERT INTO topic_slug (slug, topic_id) VALUES ('oldest', ${topicId})`;
    const [sub] = await sql<{ id: string }[]>`
      INSERT INTO subtopic (topic_id, slug, title) VALUES (${topicId}, 'part', 'Part')
      RETURNING id
    `;
    const [identity] = await sql<{ id: string }[]>`
      INSERT INTO indicator (team_id) VALUES (${IMPORTED_INDICATOR_TEAM_ID}) RETURNING id
    `;
    if (!sub || !identity) throw new Error('Fixture missing');
    indicatorId = identity.id;
    const [version] = await sql<{ id: string }[]>`
      INSERT INTO indicator_version
        (indicator_id, name, slug, status, published_at, created_by, updated_by)
      VALUES (${indicatorId}, 'Placed', 'placed', 'published', now(), ${ACTOR}, ${ACTOR})
      RETURNING id
    `;
    if (!version) throw new Error('Version fixture missing');
    await sql`
      INSERT INTO indicator_version_topic (indicator_version_id, topic_id)
      VALUES (${version.id}, ${topicId})
    `;
    await sql`
      INSERT INTO indicator_version_subtopic (indicator_version_id, topic_id, subtopic_id)
      VALUES (${version.id}, ${topicId}, ${sub.id})
    `;

    await migrateThrough(sql, MIGRATION);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('publishes an existing topic as of when it was added, so it stays live', async () => {
    const [row] = await sql`SELECT published_at, retired_at FROM topic WHERE id = ${topicId}`;

    expect(row).toEqual({ published_at: createdAt, retired_at: null });
  });

  it('keeps the topic, its slugs, its sub-topic and its indicator links in the public views', async () => {
    const counts = await sql`
      SELECT
        (SELECT count(*)::int FROM published.topic WHERE id = ${topicId}) AS topics,
        (SELECT count(*)::int FROM published.topic_slug WHERE topic_id = ${topicId}) AS slugs,
        (SELECT count(*)::int FROM published.subtopic WHERE topic_id = ${topicId}) AS subtopics,
        (SELECT count(*)::int FROM published.indicator_topic
          WHERE indicator_id = ${indicatorId}) AS indicator_topics,
        (SELECT count(*)::int FROM published.indicator_subtopic
          WHERE indicator_id = ${indicatorId}) AS indicator_subtopics
    `;

    expect(counts).toEqual([
      { topics: 1, slugs: 1, subtopics: 1, indicator_topics: 1, indicator_subtopics: 1 },
    ]);
  });

  it('refuses a topic retired without being published', async () => {
    await expect(
      sql`
        INSERT INTO topic (slug, title, description, retired_at, created_by, updated_by)
        VALUES ('never', 'Never', 'x', now(), ${ACTOR}, ${ACTOR})
      `,
    ).rejects.toMatchObject({ code: '23514' });
  });
});
