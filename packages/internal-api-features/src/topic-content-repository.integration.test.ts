import { FAKE_USER_IDS } from '@fphd/auth';
import { type Database, schema } from '@fphd/db';
import { apiLogin, auditEntriesFor, createTestDb } from '@fphd/db/testing';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { editVersion } from './edit-version.ts';
import { AS_ACTOR, repositoryTest } from './indicator-repository.testing.ts';
import type { TopicContentField } from './topic-content-contract.ts';
import { getTopicContent, updateTopicContent } from './topic-content-repository.ts';
import { createTopic, getTopicById } from './topic-repository.ts';

const { topic, topicContent } = schema;

const UNKNOWN_ID = '00000000-0000-7000-8000-0000000000ff';

function versionOf(text: string): string {
  return editVersion({ content: text });
}

/** The precondition of a form shown when the field held `text`. */
function shown(text: string) {
  return { version: versionOf(text), versionOf };
}

/** A topic another user last changed, so a write's own touch on it shows. */
async function newTopic(db: Database, slug: string): Promise<string> {
  const created = await createTopic(db, { slug, title: `Topic ${slug}` }, AS_ACTOR);
  if (!created.ok) throw new Error(`createTopic refused ${slug}`);
  await db
    .update(topic)
    .set({ updatedBy: FAKE_USER_IDS.imrgManager })
    .where(eq(topic.id, created.topic.id));
  return created.topic.id;
}

async function save(db: Database, topicId: string, field: TopicContentField, text: string) {
  const current = await getTopicContent(db, topicId);
  if (current === undefined) throw new Error(`No topic ${topicId}`);
  return updateTopicContent(db, topicId, field, text, AS_ACTOR, shown(current[field]));
}

async function contentRow(db: Database, topicId: string) {
  const [row] = await db.select().from(topicContent).where(eq(topicContent.topicId, topicId));
  return row;
}

describe('getTopicContent', () => {
  repositoryTest('reads every field of a new topic as empty', async ({ db }) => {
    const topicId = await newTopic(db, 'content-new');

    expect(await getTopicContent(db, topicId)).toEqual({
      'overview-summary': '',
      'official-statistics': '',
      reports: '',
      'regional-and-local': '',
      'other-information': '',
    });
  });

  repositoryTest('reads nothing for a topic that does not exist', async ({ db }) => {
    expect(await getTopicContent(db, UNKNOWN_ID)).toBeUndefined();
  });
});

describe('updateTopicContent', () => {
  repositoryTest(
    "saves the overview summary as the topic's description, records it and marks the topic edited",
    async ({ db }) => {
      const topicId = await newTopic(db, 'content-summary');

      expect(await save(db, topicId, 'overview-summary', 'About **this** topic.')).toEqual({
        ok: true,
        changed: true,
      });

      const saved = await getTopicById(db, topicId);
      expect(saved?.description).toBe('About **this** topic.');
      expect(saved?.updatedBy).toBe(AS_ACTOR.userId);
      expect(await contentRow(db, topicId)).toBeUndefined();
      expect((await auditEntriesFor(db, topicId)).at(-1)).toMatchObject({
        action: 'topic.page_content_changed',
        changes: { overviewSummary: { before: null, after: 'About **this** topic.' } },
      });
    },
  );

  repositoryTest(
    'saves another field in the topic content row, and changes it again',
    async ({ db }) => {
      const topicId = await newTopic(db, 'content-reports');

      await save(db, topicId, 'reports', '- [First](https://example.com/first)');
      await save(db, topicId, 'reports', '- [Second](https://example.com/second)');

      expect(await contentRow(db, topicId)).toEqual({
        topicId,
        officialStatistics: null,
        reports: '- [Second](https://example.com/second)',
        regionalAndLocal: null,
        otherInformation: null,
      });
      expect((await getTopicById(db, topicId))?.updatedBy).toBe(AS_ACTOR.userId);
      expect((await auditEntriesFor(db, topicId)).at(-1)).toMatchObject({
        action: 'topic.page_content_changed',
        changes: {
          reports: {
            before: '- [First](https://example.com/first)',
            after: '- [Second](https://example.com/second)',
          },
        },
      });
    },
  );

  repositoryTest('clears a field to null on empty text, keeping the row', async ({ db }) => {
    const topicId = await newTopic(db, 'content-clear');
    await save(db, topicId, 'other-information', 'Something to say.');

    expect(await save(db, topicId, 'other-information', '')).toEqual({ ok: true, changed: true });

    expect(await contentRow(db, topicId)).toMatchObject({ topicId, otherInformation: null });
    expect((await auditEntriesFor(db, topicId)).at(-1)?.changes).toEqual({
      otherInformation: { before: 'Something to say.', after: null },
    });
  });

  repositoryTest(
    'writes and records nothing when the text matches, empty or not',
    async ({ db }) => {
      const topicId = await newTopic(db, 'content-unchanged');
      const entriesBefore = await auditEntriesFor(db, topicId);

      expect(await save(db, topicId, 'regional-and-local', '')).toEqual({
        ok: true,
        changed: false,
      });
      expect(await save(db, topicId, 'overview-summary', '')).toEqual({
        ok: true,
        changed: false,
      });

      expect(await contentRow(db, topicId)).toBeUndefined();
      expect((await getTopicById(db, topicId))?.updatedBy).toBe(FAKE_USER_IDS.imrgManager);
      expect(await auditEntriesFor(db, topicId)).toEqual(entriesBefore);
    },
  );

  repositoryTest(
    'refuses a save of a field changed since the form was shown, with its current version',
    async ({ db }) => {
      const topicId = await newTopic(db, 'content-stale');
      await save(db, topicId, 'official-statistics', 'Their text');

      expect(
        await updateTopicContent(
          db,
          topicId,
          'official-statistics',
          'My text',
          AS_ACTOR,
          shown(''),
        ),
      ).toEqual({ ok: false, reason: 'changed', version: versionOf('Their text') });
      expect((await contentRow(db, topicId))?.officialStatistics).toBe('Their text');
    },
  );

  repositoryTest(
    "saves a field whatever has changed since in the topic's other fields and name",
    async ({ db }) => {
      const topicId = await newTopic(db, 'content-other-fields');
      const shownReports = shown('');
      await save(db, topicId, 'overview-summary', 'A summary written since.');
      await save(db, topicId, 'other-information', 'Other information written since.');
      await db.update(topic).set({ title: 'Renamed since' }).where(eq(topic.id, topicId));

      expect(
        await updateTopicContent(db, topicId, 'reports', 'My report', AS_ACTOR, shownReports),
      ).toEqual({ ok: true, changed: true });
    },
  );

  repositoryTest('answers a topic that does not exist with not found', async ({ db }) => {
    expect(
      await updateTopicContent(db, UNKNOWN_ID, 'reports', 'Text', AS_ACTOR, shown('')),
    ).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('connected as internal_api', () => {
  it('saves and clears page content through the repository', async () => {
    const testDb = await createTestDb({ template: 'core' });
    const apiDb = testDb.connectDb({ login: apiLogin('internal_api') });

    try {
      const topicId = await newTopic(testDb.db, 'api-content');

      expect(await save(apiDb, topicId, 'overview-summary', 'A summary.')).toMatchObject({
        changed: true,
      });
      expect(await save(apiDb, topicId, 'reports', 'A report.')).toMatchObject({ changed: true });
      expect(await save(apiDb, topicId, 'reports', '')).toMatchObject({ changed: true });
      expect(await getTopicContent(apiDb, topicId)).toMatchObject({
        'overview-summary': 'A summary.',
        reports: '',
      });
    } finally {
      await testDb.drop();
    }
  });
});
