import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { migrateBefore, migrateThrough } from './testing.ts';

const { SYSTEM_USER_IDS } = schema;

const MIGRATION = '0132_rename-subtopics';
const IMPORTER = SYSTEM_USER_IDS.coreDataImport;
/** A person the test adds, standing in for an admin who last edited both topics. */
const ADMIN = '01a1b6f0-0000-7000-8000-000000000001';
const EDITED_AT = '2026-11-01T00:00:00Z';
const HEART_ID = '01a15bd5-b818-7422-881d-f1afe8ece458';
const BREATHING_ID = '01a15bd5-b819-7198-9a23-2c2747eea2e0';
const CARDIOVASCULAR_ID = '01a15bd8-dac0-7004-9175-39f8569ea390';
const COPD_ID = '01a15bd8-dac0-7004-9175-3a0e6472035a';
const ADDED_ID = '01a1b6f0-0000-7000-8000-000000000002';

interface Subtopic {
  id: string;
  topicId: string;
  slug: string;
  title: string;
}

const CARDIOVASCULAR: Subtopic = {
  id: CARDIOVASCULAR_ID,
  topicId: HEART_ID,
  slug: 'all-cardiovascular-disease',
  title: 'All cardiovascular disease',
};
const COPD: Subtopic = { id: COPD_ID, topicId: BREATHING_ID, slug: 'copd', title: 'COPD' };

const CARDIOVASCULAR_RENAMED: Subtopic = {
  ...CARDIOVASCULAR,
  slug: 'other-cardiovascular-disease',
  title: 'Other cardiovascular disease',
};
const COPD_RENAMED: Subtopic = {
  ...COPD,
  slug: 'chronic-obstructive-pulmonary-disease',
  title: 'Chronic obstructive pulmonary disease (COPD)',
};

describe(`migration ${MIGRATION}`, () => {
  let testDb: TestDb | undefined;

  afterEach(async () => {
    await testDb?.drop();
    testDb = undefined;
  });

  /** Migrates a database holding these sub-topics, and returns what it holds afterwards. */
  async function migrateWith(subtopics: readonly Subtopic[]) {
    testDb = await createTestDb({ template: 'unmigrated' });
    const { sql } = testDb;
    await migrateBefore(sql, MIGRATION);
    await sql`
      INSERT INTO app_user (id, display_name, kind) VALUES (${ADMIN}, 'Topic admin', 'person')
    `;
    for (const [id, slug] of [
      [HEART_ID, 'heart'],
      [BREATHING_ID, 'breathing'],
    ] as const) {
      await sql`
        INSERT INTO topic
          (id, slug, title, description, published_at, created_by, updated_by, created_at, updated_at)
        VALUES
          (${id}, ${slug}, ${slug}, '', ${EDITED_AT}, ${IMPORTER}, ${ADMIN}, ${EDITED_AT}, ${EDITED_AT})
      `;
    }
    for (const { id, topicId, slug, title } of subtopics) {
      await sql`
        INSERT INTO subtopic (id, topic_id, slug, title)
        VALUES (${id}, ${topicId}, ${slug}, ${title})
      `;
    }

    await migrateThrough(sql, MIGRATION);

    const stored = await sql<Subtopic[]>`
      SELECT id, topic_id AS "topicId", slug, title FROM subtopic ORDER BY id
    `;
    const edited = await sql<{ id: string }[]>`
      SELECT id FROM topic
      WHERE updated_by = ${IMPORTER} AND updated_at > ${EDITED_AT}::timestamptz
      ORDER BY id
    `;
    return { subtopics: [...stored], topicsEditedByImport: edited.map(({ id }) => id) };
  }

  it('renames both sub-topics and marks their topics as edited by the core data import', async () => {
    expect(await migrateWith([CARDIOVASCULAR, COPD])).toEqual({
      subtopics: [CARDIOVASCULAR_RENAMED, COPD_RENAMED],
      topicsEditedByImport: [HEART_ID, BREATHING_ID],
    });
  });

  it("keeps an admin's rename and leaves its topic alone", async () => {
    const renamedByAdmin = { ...COPD, slug: 'copd-and-emphysema', title: 'COPD and emphysema' };

    expect(await migrateWith([CARDIOVASCULAR, renamedByAdmin])).toEqual({
      subtopics: [CARDIOVASCULAR_RENAMED, renamedByAdmin],
      topicsEditedByImport: [HEART_ID],
    });
  });

  it('leaves a sub-topic alone when its topic already has one with the new slug', async () => {
    const added = { ...CARDIOVASCULAR_RENAMED, id: ADDED_ID };

    expect(await migrateWith([CARDIOVASCULAR, COPD, added])).toEqual({
      subtopics: [CARDIOVASCULAR, COPD_RENAMED, added],
      topicsEditedByImport: [BREATHING_ID],
    });
  });

  it('changes nothing in a database that holds neither sub-topic', async () => {
    expect(await migrateWith([])).toEqual({ subtopics: [], topicsEditedByImport: [] });
  });
});
