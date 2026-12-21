import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrateBefore, migrateThrough } from './testing.ts';

const { SYSTEM_USER_IDS } = schema;

const MIGRATION = '0130_topic-framework-descriptions';
const IMPORTER = SYSTEM_USER_IDS.coreDataImport;
/** A person the test adds, standing in for an admin who edits a topic. */
const ADMIN = '01a1b6f0-0000-7000-8000-000000000001';
const IMPORTED_AT = '2026-11-01T00:00:00Z';
const LIVER_ID = '019f93b8-2b47-75d0-b03a-edc26d6344d9';
const INFECTION_ID = '01a15bd5-b819-7198-9a23-2c2c9834e0f9';
const FAIRNESS_ID = '01a15bd5-b819-7198-9a23-2c32f52ed884';

interface TopicRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  updatedBy: string;
}

/** Each topic's slug and title, and the description the core data import gave it before 0130. */
const IMPORTED: readonly TopicRow[] = [
  {
    id: LIVER_ID,
    slug: 'liver-disease',
    title: 'Liver disease',
    description: 'Liver disease, including disease linked to alcohol and fatty liver.',
    updatedBy: IMPORTER,
  },
  {
    id: INFECTION_ID,
    slug: 'stopping-the-spread-of-infection',
    title: 'Stopping the spread of infection',
    description:
      'How infections are prevented, detected and controlled, including vaccination, healthcare-associated infections and antibiotic resistance (health protection).',
    updatedBy: IMPORTER,
  },
  {
    id: FAIRNESS_ID,
    slug: 'fairness-in-health-and-vulnerable-groups',
    title: 'Fairness in health and vulnerable groups',
    description:
      'Differences in health between areas and groups, and the health of groups at greater risk of poor health.',
    updatedBy: IMPORTER,
  },
];

/** The descriptions 0130 gives the three topics, from the tagging framework document. */
const FRAMEWORK_DESCRIPTIONS: Readonly<Record<string, string>> = {
  [LIVER_ID]: 'Liver disease, including disease linked to alcohol.',
  [INFECTION_ID]:
    'How infections are prevented, detected and controlled, including vaccination (health protection).',
  [FAIRNESS_ID]:
    'Differences in health and inequalities between areas and groups, and the health of groups at greater risk of poor health.',
};

interface StoredTopic {
  description: string;
  updatedBy: string;
  editedSinceImport: boolean;
}

async function topicsInDatabase(sql: postgres.Sql): Promise<Record<string, StoredTopic>> {
  const rows = await sql<
    { id: string; description: string; updated_by: string; edited_since_import: boolean }[]
  >`
    SELECT id, description, updated_by, updated_at > ${IMPORTED_AT}::timestamptz AS edited_since_import
    FROM topic
    WHERE id IN ${sql(IMPORTED.map(({ id }) => id))}
  `;
  return Object.fromEntries(
    rows.map((row) => [
      row.id,
      {
        description: row.description,
        updatedBy: row.updated_by,
        editedSinceImport: row.edited_since_import,
      },
    ]),
  );
}

async function migrateWith(topics: readonly TopicRow[]): Promise<TestDb> {
  const testDb = await createTestDb({ template: 'unmigrated' });
  await migrateBefore(testDb.sql, MIGRATION);
  await testDb.sql`
    INSERT INTO app_user (id, display_name, kind) VALUES (${ADMIN}, 'Topic admin', 'person')
  `;
  for (const { id, slug, title, description, updatedBy } of topics) {
    await testDb.sql`
      INSERT INTO topic
        (id, slug, title, description, published_at, created_by, updated_by, created_at, updated_at)
      VALUES
        (${id}, ${slug}, ${title}, ${description}, ${IMPORTED_AT}, ${IMPORTER}, ${updatedBy},
         ${IMPORTED_AT}, ${IMPORTED_AT})
    `;
  }
  await migrateThrough(testDb.sql, MIGRATION);
  return testDb;
}

/** A topic as 0130 leaves it once it has changed the description. */
function changedByMigration(id: string): StoredTopic {
  return {
    description: FRAMEWORK_DESCRIPTIONS[id] ?? '',
    updatedBy: IMPORTER,
    editedSinceImport: true,
  };
}

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await migrateWith(IMPORTED);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("gives the three topics the framework's descriptions, as an edit by the core data import", async () => {
    expect(await topicsInDatabase(testDb.sql)).toEqual({
      [LIVER_ID]: changedByMigration(LIVER_ID),
      [INFECTION_ID]: changedByMigration(INFECTION_ID),
      [FAIRNESS_ID]: changedByMigration(FAIRNESS_ID),
    });
  });
});

describe(`migration ${MIGRATION} where an admin has changed a description`, () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await migrateWith(
      IMPORTED.map((topic) =>
        topic.id === LIVER_ID
          ? { ...topic, description: 'An admin wrote this.', updatedBy: ADMIN }
          : topic,
      ),
    );
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("keeps the admin's description and last edit, and changes the other two", async () => {
    expect(await topicsInDatabase(testDb.sql)).toEqual({
      [LIVER_ID]: {
        description: 'An admin wrote this.',
        updatedBy: ADMIN,
        editedSinceImport: false,
      },
      [INFECTION_ID]: changedByMigration(INFECTION_ID),
      [FAIRNESS_ID]: changedByMigration(FAIRNESS_ID),
    });
  });
});
