import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseTopicsFile } from './parse-topics-file.ts';
import { migrateBefore, migrateThrough } from './testing.ts';
import { insertTopicContent, parseTopicContentFile } from './topic-content-core-data.ts';

const { SYSTEM_USER_IDS } = schema;

const MIGRATION = '0122_topic-content';
const ACTOR = SYSTEM_USER_IDS.coreDataImport;
const DIABETES_ID = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8';
const OTHER_ID = '019f93b8-2b47-75d0-b03a-edb3edd0ffbc';

function committed(file: string): unknown {
  return JSON.parse(readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf-8'));
}

/** Diabetes's description as the core data import gave it before this migration. */
const IMPORTED_DESCRIPTION = 'Diabetes prevalence and risk, care and treatment, and complications.';

/** Diabetes as the core data files give it: its description and its page content. */
function diabetesInCoreData() {
  const topic = parseTopicsFile(committed('../data/topics.json')).find(
    ({ id }) => id === DIABETES_ID,
  );
  const content = parseTopicContentFile(committed('../data/topic-content.json')).find(
    ({ topicId }) => topicId === DIABETES_ID,
  );
  if (topic === undefined || content === undefined) throw new Error('Diabetes missing from files');
  return {
    description: topic.description,
    content: {
      official_statistics: content.officialStatistics ?? null,
      reports: content.reports ?? null,
      regional_and_local: content.regionalAndLocal ?? null,
      other_information: content.otherInformation ?? null,
    },
  };
}

async function diabetesInDatabase(sql: postgres.Sql) {
  const [topic] = await sql<{ description: string }[]>`
    SELECT description FROM topic WHERE id = ${DIABETES_ID}
  `;
  const [content] = await sql`
    SELECT official_statistics, reports, regional_and_local, other_information
    FROM topic_content WHERE topic_id = ${DIABETES_ID}
  `;
  return { description: topic?.description, content };
}

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;
  let sql: postgres.Sql;

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    sql = testDb.sql;
    await migrateBefore(sql, MIGRATION);

    await sql`
      INSERT INTO topic (id, slug, title, description, published_at, created_by, updated_by)
      VALUES
        (${DIABETES_ID}, 'diabetes', 'Diabetes', ${IMPORTED_DESCRIPTION}, now(), ${ACTOR}, ${ACTOR}),
        (${OTHER_ID}, 'cancer', 'Cancer', 'About cancer.', now(), ${ACTOR}, ${ACTOR})
    `;

    await migrateThrough(sql, MIGRATION);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("moves Diabetes's page content from code, as the core data files give it", async () => {
    expect(await diabetesInDatabase(sql)).toEqual(diabetesInCoreData());
  });

  it('gives no other topic page content', async () => {
    const rows = await sql`SELECT topic_id FROM topic_content WHERE topic_id <> ${DIABETES_ID}`;
    const [other] = await sql<{ description: string }[]>`
      SELECT description FROM topic WHERE id = ${OTHER_ID}
    `;

    expect(rows).toEqual([]);
    expect(other?.description).toBe('About cancer.');
  });
});

describe(`migration ${MIGRATION} where an admin has changed Diabetes's description`, () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    await migrateBefore(testDb.sql, MIGRATION);
    await testDb.sql`
      INSERT INTO topic (id, slug, title, description, published_at, created_by, updated_by)
      VALUES (${DIABETES_ID}, 'diabetes', 'Diabetes', 'An admin wrote this.', now(), ${ACTOR}, ${ACTOR})
    `;
    await migrateThrough(testDb.sql, MIGRATION);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('keeps their description and still moves the page content', async () => {
    const { description, content } = await diabetesInDatabase(testDb.sql);

    expect(description).toBe('An admin wrote this.');
    expect(content).toEqual(diabetesInCoreData().content);
  });
});

describe(`migration ${MIGRATION} on a database without topics`, () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'unmigrated' });
    await migrateThrough(testDb.sql, MIGRATION);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('adds no page content, leaving Diabetes to the core data import', async () => {
    expect(await testDb.sql`SELECT topic_id FROM topic_content`).toEqual([]);
  });
});

describe('the core data import', () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await createTestDb({ template: 'core' });
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("gives a new database Diabetes's description and page content", async () => {
    expect(await diabetesInDatabase(testDb.sql)).toEqual(diabetesInCoreData());
  });

  it("keeps an admin's edit, a cleared field included, when it runs again", async () => {
    await testDb.sql`
      UPDATE topic_content
      SET official_statistics = NULL, reports = 'An admin added this.'
      WHERE topic_id = ${DIABETES_ID}
    `;
    const records = parseTopicContentFile(committed('../data/topic-content.json'));

    expect(await insertTopicContent(testDb.db, records)).toEqual({
      inserted: 0,
      updated: 0,
      unchanged: records.length,
    });
    expect((await diabetesInDatabase(testDb.sql)).content).toMatchObject({
      official_statistics: null,
      reports: 'An admin added this.',
    });
  });

  it('adds the content of a topic that has none yet', async () => {
    await testDb.sql`DELETE FROM topic_content WHERE topic_id = ${OTHER_ID}`;

    expect(
      await insertTopicContent(testDb.db, [{ topicId: OTHER_ID, otherInformation: 'New.' }]),
    ).toEqual({ inserted: 1, updated: 0, unchanged: 0 });
    const [row] = await testDb.sql`
      SELECT other_information FROM topic_content WHERE topic_id = ${OTHER_ID}
    `;
    expect(row).toEqual({ other_information: 'New.' });
  });
});
