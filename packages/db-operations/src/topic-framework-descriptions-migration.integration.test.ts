import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseTopicsFile } from './parse-topics-file.ts';
import { migrateBefore, migrateThrough } from './testing.ts';

const { SYSTEM_USER_IDS } = schema;

const MIGRATION = '0130_topic-framework-descriptions';
const ACTOR = SYSTEM_USER_IDS.coreDataImport;
const LIVER_ID = '019f93b8-2b47-75d0-b03a-edc26d6344d9';
const INFECTION_ID = '01a15bd5-b819-7198-9a23-2c2c9834e0f9';
const FAIRNESS_ID = '01a15bd5-b819-7198-9a23-2c32f52ed884';

/** Each topic's slug and title, and the description the core data import gave it before 0130. */
const IMPORTED = [
  {
    id: LIVER_ID,
    slug: 'liver-disease',
    title: 'Liver disease',
    description: 'Liver disease, including disease linked to alcohol and fatty liver.',
  },
  {
    id: INFECTION_ID,
    slug: 'stopping-the-spread-of-infection',
    title: 'Stopping the spread of infection',
    description:
      'How infections are prevented, detected and controlled, including vaccination, healthcare-associated infections and antibiotic resistance (health protection).',
  },
  {
    id: FAIRNESS_ID,
    slug: 'fairness-in-health-and-vulnerable-groups',
    title: 'Fairness in health and vulnerable groups',
    description:
      'Differences in health between areas and groups, and the health of groups at greater risk of poor health.',
  },
];

/** The descriptions the core data file gives the three topics now. */
function descriptionsInCoreData(): Record<string, string> {
  const path = fileURLToPath(new URL('../data/topics.json', import.meta.url));
  const topics = parseTopicsFile(JSON.parse(readFileSync(path, 'utf-8')));
  return Object.fromEntries(
    IMPORTED.map(({ id }) => [id, topics.find((topic) => topic.id === id)?.description ?? '']),
  );
}

async function descriptionsInDatabase(sql: postgres.Sql): Promise<Record<string, string>> {
  const rows = await sql<{ id: string; description: string }[]>`
    SELECT id, description FROM topic WHERE id IN ${sql(IMPORTED.map(({ id }) => id))}
  `;
  return Object.fromEntries(rows.map(({ id, description }) => [id, description]));
}

async function migrateWith(topics: typeof IMPORTED): Promise<TestDb> {
  const testDb = await createTestDb({ template: 'unmigrated' });
  await migrateBefore(testDb.sql, MIGRATION);
  for (const { id, slug, title, description } of topics) {
    await testDb.sql`
      INSERT INTO topic (id, slug, title, description, published_at, created_by, updated_by)
      VALUES (${id}, ${slug}, ${title}, ${description}, now(), ${ACTOR}, ${ACTOR})
    `;
  }
  await migrateThrough(testDb.sql, MIGRATION);
  return testDb;
}

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await migrateWith(IMPORTED);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it('gives the three topics the descriptions the core data file holds', async () => {
    expect(await descriptionsInDatabase(testDb.sql)).toEqual(descriptionsInCoreData());
  });
});

describe(`migration ${MIGRATION} where an admin has changed a description`, () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await migrateWith(
      IMPORTED.map((topic) =>
        topic.id === LIVER_ID ? { ...topic, description: 'An admin wrote this.' } : topic,
      ),
    );
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("keeps the admin's description and changes the other two", async () => {
    expect(await descriptionsInDatabase(testDb.sql)).toEqual({
      ...descriptionsInCoreData(),
      [LIVER_ID]: 'An admin wrote this.',
    });
  });
});
