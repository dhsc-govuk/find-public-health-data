import { FAKE_USER_IDS } from '@fphd/auth';
import { type Database, schema } from '@fphd/db';
import { apiLogin, auditEntriesFor, createTestDb } from '@fphd/db/testing';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { editVersion } from './edit-version.ts';
import {
  AS_ACTOR,
  indicatorWithTwoPublications,
  newDraft,
  repositoryTest,
} from './indicator-repository.testing.ts';
import {
  createSubtopic,
  deleteSubtopic,
  listSubtopics,
  type SubtopicRow,
  updateSubtopic,
} from './subtopic-repository.ts';
import { createTopic, getTopicById } from './topic-repository.ts';

const { indicatorVersionSubtopic, indicatorVersionTopic, subtopic, topic } = schema;

const UNKNOWN_ID = '00000000-0000-7000-8000-0000000000ff';

function versionOf({ title, slug }: SubtopicRow) {
  return { version: editVersion({ title, slug }), versionOf: versionOfRow };
}

function versionOfRow({ title, slug }: SubtopicRow) {
  return editVersion({ title, slug });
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

async function newSubtopic(db: Database, topicId: string, title: string): Promise<SubtopicRow> {
  const slug = title.toLowerCase().replaceAll(' ', '-');
  const created = await createSubtopic(db, topicId, { slug, title }, AS_ACTOR);
  if (!created.ok) throw new Error(`createSubtopic refused ${title}`);
  return created.subtopic;
}

/** Places the indicator version in the sub-topic, and so in its topic. */
async function place(db: Database, versionId: string, child: SubtopicRow) {
  await db
    .insert(indicatorVersionTopic)
    .values({ indicatorVersionId: versionId, topicId: child.topicId })
    .onConflictDoNothing();
  await db
    .insert(indicatorVersionSubtopic)
    .values({ indicatorVersionId: versionId, topicId: child.topicId, subtopicId: child.id });
}

async function lastEditorOf(db: Database, topicId: string) {
  return (await getTopicById(db, topicId))?.updatedBy;
}

describe('createSubtopic', () => {
  repositoryTest('adds the sub-topic to the topic and records it', async ({ db }) => {
    const topicId = await newTopic(db, 'add-subtopic');

    const result = await createSubtopic(
      db,
      topicId,
      { slug: 'heart-failure', title: 'Heart failure' },
      AS_ACTOR,
    );

    expect(result).toMatchObject({
      ok: true,
      subtopic: { topicId, slug: 'heart-failure', title: 'Heart failure' },
    });
    if (!result.ok) return;
    expect(await listSubtopics(db, topicId)).toMatchObject([{ title: 'Heart failure' }]);
    expect(await auditEntriesFor(db, result.subtopic.id)).toMatchObject([
      {
        action: 'subtopic.created',
        changes: {
          slug: { before: null, after: 'heart-failure' },
          title: { before: null, after: 'Heart failure' },
        },
      },
    ]);
  });

  repositoryTest('marks the topic as last changed by whoever added it', async ({ db }) => {
    const topicId = await newTopic(db, 'add-touches');

    await newSubtopic(db, topicId, 'Touches topic');

    expect(await lastEditorOf(db, topicId)).toBe(AS_ACTOR.userId);
  });

  repositoryTest("refuses a name another of the topic's sub-topics has", async ({ db }) => {
    const topicId = await newTopic(db, 'add-taken');
    await newSubtopic(db, topicId, 'Taken');

    expect(await createSubtopic(db, topicId, { slug: 'taken', title: 'Taken' }, AS_ACTOR)).toEqual({
      ok: false,
      reason: 'slug_taken',
    });
    expect(await listSubtopics(db, topicId)).toHaveLength(1);
  });

  repositoryTest("allows a name another topic's sub-topic has", async ({ db }) => {
    const first = await newTopic(db, 'add-first');
    const second = await newTopic(db, 'add-second');
    await newSubtopic(db, first, 'Shared');

    expect(
      await createSubtopic(db, second, { slug: 'shared', title: 'Shared' }, AS_ACTOR),
    ).toMatchObject({ ok: true });
  });

  repositoryTest('reports a topic that does not exist', async ({ db }) => {
    expect(
      await createSubtopic(db, UNKNOWN_ID, { slug: 'orphan', title: 'Orphan' }, AS_ACTOR),
    ).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('listSubtopics', () => {
  repositoryTest("lists only the topic's own sub-topics, by name", async ({ db }) => {
    const topicId = await newTopic(db, 'list-own');
    const other = await newTopic(db, 'list-other');
    await newSubtopic(db, topicId, 'Zebra');
    await newSubtopic(db, topicId, 'Aardvark');
    await newSubtopic(db, other, 'Elsewhere');

    expect((await listSubtopics(db, topicId)).map(({ title }) => title)).toEqual([
      'Aardvark',
      'Zebra',
    ]);
  });
});

describe('updateSubtopic', () => {
  repositoryTest('renames the sub-topic, moving its slug, and records it', async ({ db }) => {
    const topicId = await newTopic(db, 'rename-subtopic');
    const child = await newSubtopic(db, topicId, 'Before');

    const result = await updateSubtopic(
      db,
      topicId,
      child.id,
      { slug: 'after', title: 'After' },
      AS_ACTOR,
      versionOf(child),
    );

    expect(result).toMatchObject({ ok: true, changed: true, subtopic: { slug: 'after' } });
    expect(await lastEditorOf(db, topicId)).toBe(AS_ACTOR.userId);
    expect((await auditEntriesFor(db, child.id)).at(-1)).toMatchObject({
      action: 'subtopic.updated',
      changes: {
        slug: { before: 'before', after: 'after' },
        title: { before: 'Before', after: 'After' },
      },
    });
  });

  repositoryTest('writes nothing when the name is the same', async ({ db }) => {
    const topicId = await newTopic(db, 'rename-same');
    const child = await newSubtopic(db, topicId, 'Same');
    await db
      .update(topic)
      .set({ updatedBy: FAKE_USER_IDS.imrgManager })
      .where(eq(topic.id, topicId));

    expect(
      await updateSubtopic(
        db,
        topicId,
        child.id,
        { slug: 'same', title: 'Same' },
        AS_ACTOR,
        versionOf(child),
      ),
    ).toMatchObject({ ok: true, changed: false });
    expect(await lastEditorOf(db, topicId)).toBe(FAKE_USER_IDS.imrgManager);
    expect(await auditEntriesFor(db, child.id)).toHaveLength(1);
  });

  repositoryTest('refuses a rename of a sub-topic changed since the form', async ({ db }) => {
    const topicId = await newTopic(db, 'rename-stale');
    const child = await newSubtopic(db, topicId, 'Stale');
    const shown = versionOf(child);
    const moved = await updateSubtopic(
      db,
      topicId,
      child.id,
      { slug: 'moved', title: 'Moved' },
      AS_ACTOR,
      shown,
    );
    if (!moved.ok) throw new Error('First rename refused');

    expect(
      await updateSubtopic(db, topicId, child.id, { slug: 'mine', title: 'Mine' }, AS_ACTOR, shown),
    ).toEqual({ ok: false, reason: 'changed', version: versionOfRow(moved.subtopic) });
  });

  repositoryTest("refuses a name another of the topic's sub-topics has", async ({ db }) => {
    const topicId = await newTopic(db, 'rename-taken');
    await newSubtopic(db, topicId, 'Taken');
    const child = await newSubtopic(db, topicId, 'Free');

    expect(
      await updateSubtopic(
        db,
        topicId,
        child.id,
        { slug: 'taken', title: 'Taken' },
        AS_ACTOR,
        versionOf(child),
      ),
    ).toEqual({ ok: false, reason: 'slug_taken' });
  });

  repositoryTest("does not find a sub-topic through another topic's id", async ({ db }) => {
    const topicId = await newTopic(db, 'rename-owner');
    const other = await newTopic(db, 'rename-stranger');
    const child = await newSubtopic(db, topicId, 'Owned');

    expect(
      await updateSubtopic(
        db,
        other,
        child.id,
        { slug: 'stolen', title: 'Stolen' },
        AS_ACTOR,
        versionOf(child),
      ),
    ).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('deleteSubtopic', () => {
  repositoryTest(
    'removes its placements on drafts and published versions, keeping the indicators in the topic',
    async ({ db }) => {
      const topicId = await newTopic(db, 'remove-placed');
      const child = await newSubtopic(db, topicId, 'Placed');
      const kept = await newSubtopic(db, topicId, 'Kept');
      const { versionId: draftId } = await newDraft(db, 'Placed draft');
      const { currentId, supersededId } = await indicatorWithTwoPublications(db, 'Placed live');
      for (const versionId of [draftId, currentId, supersededId]) await place(db, versionId, child);
      await place(db, currentId, kept);

      expect(await deleteSubtopic(db, topicId, child.id, AS_ACTOR)).toEqual({ ok: true });

      expect(await db.select().from(subtopic).where(eq(subtopic.id, child.id))).toEqual([]);
      expect(
        await db
          .select({ subtopicId: indicatorVersionSubtopic.subtopicId })
          .from(indicatorVersionSubtopic)
          .where(eq(indicatorVersionSubtopic.topicId, topicId)),
      ).toEqual([{ subtopicId: kept.id }]);
      expect(
        await db
          .select({ id: indicatorVersionTopic.indicatorVersionId })
          .from(indicatorVersionTopic)
          .where(eq(indicatorVersionTopic.topicId, topicId)),
      ).toHaveLength(3);
      expect(await lastEditorOf(db, topicId)).toBe(AS_ACTOR.userId);
      expect((await auditEntriesFor(db, child.id)).at(-1)).toMatchObject({
        action: 'subtopic.deleted',
        changes: {
          title: { before: 'Placed', after: null },
          indicatorVersionIds: {
            before: [draftId, currentId, supersededId].sort(),
            after: [],
          },
        },
      });
    },
  );

  repositoryTest('removes a sub-topic nothing is placed in', async ({ db }) => {
    const topicId = await newTopic(db, 'remove-empty');
    const child = await newSubtopic(db, topicId, 'Empty');

    expect(await deleteSubtopic(db, topicId, child.id, AS_ACTOR)).toEqual({ ok: true });
    expect((await auditEntriesFor(db, child.id)).at(-1)?.changes).not.toHaveProperty(
      'indicatorVersionIds',
    );
  });

  repositoryTest("does not find a sub-topic through another topic's id", async ({ db }) => {
    const topicId = await newTopic(db, 'remove-owner');
    const other = await newTopic(db, 'remove-stranger');
    const child = await newSubtopic(db, topicId, 'Owned');

    expect(await deleteSubtopic(db, other, child.id, AS_ACTOR)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(await listSubtopics(db, topicId)).toHaveLength(1);
  });
});

describe('connected as internal_api', () => {
  it('adds, renames and removes a sub-topic through the repository', async () => {
    const testDb = await createTestDb({ template: 'core' });
    const apiDb = testDb.connectDb({ login: apiLogin('internal_api') });

    try {
      const topicId = await newTopic(testDb.db, 'api-subtopics');
      const created = await createSubtopic(
        apiDb,
        topicId,
        { slug: 'api-added', title: 'API added' },
        AS_ACTOR,
      );
      if (!created.ok) throw new Error('createSubtopic refused');

      expect(
        await updateSubtopic(
          apiDb,
          topicId,
          created.subtopic.id,
          { slug: 'api-renamed', title: 'API renamed' },
          AS_ACTOR,
          versionOf(created.subtopic),
        ),
      ).toMatchObject({ ok: true, changed: true });
      expect(await deleteSubtopic(apiDb, topicId, created.subtopic.id, AS_ACTOR)).toEqual({
        ok: true,
      });
      expect(await listSubtopics(apiDb, topicId)).toEqual([]);
    } finally {
      await testDb.drop();
    }
  });
});
