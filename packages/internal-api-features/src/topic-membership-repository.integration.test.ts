import { FAKE_USER_IDS } from '@fphd/auth';
import { type Database, schema } from '@fphd/db';
import { apiLogin, auditEntriesFor, createTestDb } from '@fphd/db/testing';
import { and, asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createDraftFromPublished } from './indicator-publish-repository.ts';
import {
  ACTOR,
  AS_ACTOR,
  indicatorWithTwoPublications,
  lockWaited,
  newDraft,
  repositoryTest,
} from './indicator-repository.testing.ts';
import { holdOpen, lockWaitedOn } from './scheduled-publication.testing.ts';
import { createSubtopic, type SubtopicRow } from './subtopic-repository.ts';
import {
  listTaggableIndicators,
  listTopicIndicators,
  setIndicatorHighlighted,
  tagIndicators,
  untagIndicator,
} from './topic-membership-repository.ts';
import { createTopic, getTopicById } from './topic-repository.ts';

const { indicatorVersion, indicatorVersionSubtopic, indicatorVersionTopic, topic, topicHighlight } =
  schema;

const UNKNOWN_ID = '00000000-0000-7000-8000-0000000000ff';

/** A live topic another user last changed, so a write's own touch on it shows. */
async function newTopic(db: Database, slug: string): Promise<string> {
  const created = await createTopic(db, { slug, title: `Topic ${slug}` }, AS_ACTOR);
  if (!created.ok) throw new Error(`createTopic refused ${slug}`);
  await db
    .update(topic)
    .set({ updatedBy: FAKE_USER_IDS.imrgManager, publishedAt: new Date() })
    .where(eq(topic.id, created.topic.id));
  return created.topic.id;
}

/** A topic that is not live: a draft, never published, or a published topic since retired. */
async function topicNotLive(db: Database, slug: string, status: 'draft' | 'retired') {
  const topicId = await newTopic(db, slug);
  await db
    .update(topic)
    .set(status === 'draft' ? { publishedAt: null } : { retiredAt: new Date() })
    .where(eq(topic.id, topicId));
  return topicId;
}

async function newSubtopic(db: Database, topicId: string, title: string): Promise<SubtopicRow> {
  const slug = title.toLowerCase().replaceAll(' ', '-');
  const created = await createSubtopic(db, topicId, { slug, title }, AS_ACTOR);
  if (!created.ok) throw new Error(`createSubtopic refused ${title}`);
  return created.subtopic;
}

/** An indicator with one published version and no update open. */
async function publishedIndicator(db: Database, name: string) {
  const created = await newDraft(db, name);
  await db
    .update(indicatorVersion)
    .set({ status: 'published', isLocked: true, publishedAt: new Date('2030-01-01T00:00:00Z') })
    .where(eq(indicatorVersion.id, created.versionId));
  return { indicatorId: created.indicatorId, publishedId: created.versionId };
}

/** An indicator with a published version and an update opened from it. */
async function indicatorWithUpdate(db: Database, name: string) {
  const published = await publishedIndicator(db, name);
  const opened = await createDraftFromPublished(db, published.indicatorId, AS_ACTOR);
  if (!opened.ok) throw new Error(`createDraftFromPublished refused: ${opened.reason}`);
  return { ...published, draftId: opened.versionId };
}

async function link(db: Database, versionId: string, topicId: string) {
  await db.insert(indicatorVersionTopic).values({ indicatorVersionId: versionId, topicId });
}

async function topicIdsOf(db: Database, versionId: string): Promise<string[]> {
  const rows = await db
    .select({ topicId: indicatorVersionTopic.topicId })
    .from(indicatorVersionTopic)
    .where(eq(indicatorVersionTopic.indicatorVersionId, versionId))
    .orderBy(asc(indicatorVersionTopic.topicId));
  return rows.map(({ topicId }) => topicId);
}

async function subtopicIdsOf(db: Database, versionId: string): Promise<string[]> {
  const rows = await db
    .select({ subtopicId: indicatorVersionSubtopic.subtopicId })
    .from(indicatorVersionSubtopic)
    .where(eq(indicatorVersionSubtopic.indicatorVersionId, versionId))
    .orderBy(asc(indicatorVersionSubtopic.subtopicId));
  return rows.map(({ subtopicId }) => subtopicId);
}

async function lastEditorOf(db: Database, topicId: string) {
  return (await getTopicById(db, topicId))?.updatedBy;
}

describe('listTopicIndicators', () => {
  repositoryTest(
    "lists the indicators whose published version is tagged, by name, whatever the topic's status",
    async ({ db }) => {
      // createTopic leaves a draft, which the published views hide.
      const topicId = await newTopic(db, 'list-tagged');
      const zinc = await publishedIndicator(db, 'Zinc intake');
      const apples = await publishedIndicator(db, 'Apple intake');
      const draftOnly = await newDraft(db, 'Draft only intake');
      const inUpdateOnly = await indicatorWithUpdate(db, 'Update only intake');
      await publishedIndicator(db, 'Untagged intake');
      await link(db, zinc.publishedId, topicId);
      await link(db, apples.publishedId, topicId);
      await link(db, draftOnly.versionId, topicId);
      await link(db, inUpdateOnly.draftId, topicId);

      expect(await listTopicIndicators(db, topicId)).toEqual([
        { id: apples.indicatorId, name: 'Apple intake', highlighted: false },
        { id: zinc.indicatorId, name: 'Zinc intake', highlighted: false },
      ]);
    },
  );

  repositoryTest('names each indicator by its current published version', async ({ db }) => {
    const topicId = await newTopic(db, 'list-current');
    const indicator = await indicatorWithTwoPublications(db, 'Current name intake');
    await link(db, indicator.currentId, topicId);
    await link(db, indicator.supersededId, topicId);

    expect(await listTopicIndicators(db, topicId)).toEqual([
      { id: indicator.indicatorId, name: 'Current name intake', highlighted: false },
    ]);
  });

  repositoryTest('is undefined for a topic that does not exist', async ({ db }) => {
    expect(await listTopicIndicators(db, UNKNOWN_ID)).toBeUndefined();
  });
});

describe('listTopicIndicators, with highlights', () => {
  repositoryTest(
    'lists highlighted indicators first, then the rest, each by name',
    async ({ db }) => {
      const topicId = await newTopic(db, 'list-highlighted');
      const apples = await publishedIndicator(db, 'Apple highlights');
      const zinc = await publishedIndicator(db, 'Zinc highlights');
      const pears = await publishedIndicator(db, 'Pear highlights');
      for (const { publishedId } of [apples, zinc, pears]) await link(db, publishedId, topicId);
      await db.insert(topicHighlight).values([
        { topicId, indicatorId: zinc.indicatorId },
        { topicId, indicatorId: pears.indicatorId },
      ]);

      expect(await listTopicIndicators(db, topicId)).toEqual([
        { id: pears.indicatorId, name: 'Pear highlights', highlighted: true },
        { id: zinc.indicatorId, name: 'Zinc highlights', highlighted: true },
        { id: apples.indicatorId, name: 'Apple highlights', highlighted: false },
      ]);
    },
  );
});

async function highlightedIn(db: Database, topicId: string): Promise<string[]> {
  const rows = await db
    .select({ indicatorId: topicHighlight.indicatorId })
    .from(topicHighlight)
    .where(eq(topicHighlight.topicId, topicId))
    .orderBy(asc(topicHighlight.indicatorId));
  return rows.map(({ indicatorId }) => indicatorId);
}

describe('listTaggableIndicators', () => {
  repositoryTest(
    'lists the published indicators the topic does not have, by name',
    async ({ db }) => {
      const topicId = await newTopic(db, 'list-taggable');
      const tagged = await publishedIndicator(db, 'Taggable tagged');
      const offered = await publishedIndicator(db, 'Taggable offered');
      // An update that has the topic does not take the indicator off the list: its published
      // version is what the tab lists.
      const inUpdateOnly = await indicatorWithUpdate(db, 'Taggable in update only');
      await newDraft(db, 'Taggable never published');
      await link(db, tagged.publishedId, topicId);
      await link(db, inUpdateOnly.draftId, topicId);

      const taggable = await listTaggableIndicators(db, topicId);

      expect(taggable).toContainEqual({ id: offered.indicatorId, name: 'Taggable offered' });
      expect(taggable).toContainEqual({
        id: inUpdateOnly.indicatorId,
        name: 'Taggable in update only',
      });
      expect(taggable?.map(({ name }) => name)).not.toContain('Taggable tagged');
      expect(taggable?.map(({ name }) => name)).not.toContain('Taggable never published');
      expect(taggable?.map(({ name }) => name)).toEqual(
        [...(taggable ?? [])].map(({ name }) => name).sort((a, b) => a.localeCompare(b)),
      );
    },
  );

  repositoryTest('is undefined for a topic that does not exist', async ({ db }) => {
    expect(await listTaggableIndicators(db, UNKNOWN_ID)).toBeUndefined();
  });
});

describe('tagIndicators', () => {
  repositoryTest(
    'tags the published version, under the sub-topic chosen, and records it on both sides',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-published');
      const child = await newSubtopic(db, topicId, 'Tag child');
      const placed = await publishedIndicator(db, 'Tag placed');
      const unplaced = await publishedIndicator(db, 'Tag unplaced');

      const result = await tagIndicators(
        db,
        topicId,
        [
          { indicatorId: placed.indicatorId, subtopicId: child.id },
          { indicatorId: unplaced.indicatorId, subtopicId: null },
        ],
        AS_ACTOR,
      );

      expect(result).toEqual({ ok: true, tagged: 2 });
      expect(await topicIdsOf(db, placed.publishedId)).toEqual([topicId]);
      expect(await subtopicIdsOf(db, placed.publishedId)).toEqual([child.id]);
      expect(await topicIdsOf(db, unplaced.publishedId)).toEqual([topicId]);
      expect(await subtopicIdsOf(db, unplaced.publishedId)).toEqual([]);
      expect(await auditEntriesFor(db, placed.indicatorId)).toContainEqual(
        expect.objectContaining({
          action: 'indicator.tagged_from_topic',
          actorId: ACTOR,
          changes: {
            topicId: { before: null, after: topicId },
            subtopicId: { before: null, after: child.id },
            versionIds: { before: null, after: [placed.publishedId] },
          },
        }),
      );
      const [topicEntry] = (await auditEntriesFor(db, topicId)).filter(
        ({ action }) => action === 'topic.indicators_tagged',
      );
      expect(topicEntry?.changes).toEqual({
        indicatorIds: {
          before: null,
          after: [placed.indicatorId, unplaced.indicatorId].sort((a, b) => a.localeCompare(b)),
        },
      });
      expect(await lastEditorOf(db, topicId)).toBe(ACTOR);
    },
  );

  repositoryTest(
    "writes through to the open update, so the tag survives the update's publication",
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-through');
      const child = await newSubtopic(db, topicId, 'Through child');
      const indicator = await indicatorWithUpdate(db, 'Tag through');

      await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: child.id }],
        AS_ACTOR,
      );

      expect(await topicIdsOf(db, indicator.draftId)).toEqual([topicId]);
      expect(await subtopicIdsOf(db, indicator.draftId)).toEqual([child.id]);

      await db
        .update(indicatorVersion)
        .set({ status: 'published', isLocked: true, publishedAt: new Date('2031-01-01T00:00:00Z') })
        .where(eq(indicatorVersion.id, indicator.draftId));

      expect(await listTopicIndicators(db, topicId)).toEqual([
        { id: indicator.indicatorId, name: 'Tag through', highlighted: false },
      ]);
    },
  );

  repositoryTest('writes through to a scheduled update locked for review', async ({ db }) => {
    const topicId = await newTopic(db, 'tag-scheduled');
    const indicator = await indicatorWithUpdate(db, 'Tag scheduled');
    await db
      .update(indicatorVersion)
      .set({ status: 'scheduled', isLocked: true })
      .where(eq(indicatorVersion.id, indicator.draftId));

    await tagIndicators(
      db,
      topicId,
      [{ indicatorId: indicator.indicatorId, subtopicId: null }],
      AS_ACTOR,
    );

    expect(await topicIdsOf(db, indicator.draftId)).toEqual([topicId]);
  });

  repositoryTest(
    'leaves an update that dropped a topic its published version still has',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-dropped');
      const indicator = await indicatorWithUpdate(db, 'Tag dropped');
      await link(db, indicator.publishedId, topicId);
      // Opening the update copied no link, as the published version had none then; the update
      // dropping the topic leaves the same rows.

      const result = await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: null }],
        AS_ACTOR,
      );

      expect(result).toEqual({ ok: true, tagged: 0 });
      expect(await topicIdsOf(db, indicator.draftId)).toEqual([]);
    },
  );

  repositoryTest(
    'changes nothing, and records nothing, for an indicator already tagged',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-again');
      const indicator = await publishedIndicator(db, 'Tag again');
      await link(db, indicator.publishedId, topicId);

      const result = await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: null }],
        AS_ACTOR,
      );

      expect(result).toEqual({ ok: true, tagged: 0 });
      expect(await auditEntriesFor(db, indicator.indicatorId)).not.toContainEqual(
        expect.objectContaining({ action: 'indicator.tagged_from_topic' }),
      );
      expect(await lastEditorOf(db, topicId)).toBe(FAKE_USER_IDS.imrgManager);
    },
  );

  repositoryTest(
    'adds no sub-topic placement to an indicator already tagged under another',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-again-elsewhere');
      const first = await newSubtopic(db, topicId, 'First child');
      const second = await newSubtopic(db, topicId, 'Second child');
      const indicator = await publishedIndicator(db, 'Tag again elsewhere');
      await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: first.id }],
        AS_ACTOR,
      );

      const result = await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: second.id }],
        AS_ACTOR,
      );

      expect(result).toEqual({ ok: true, tagged: 0 });
      expect(await subtopicIdsOf(db, indicator.publishedId)).toEqual([first.id]);
    },
  );

  repositoryTest(
    'leaves an update that already has the topic with the sub-topics its publisher chose',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-update-has-it');
      const chosen = await newSubtopic(db, topicId, 'Chosen child');
      const asked = await newSubtopic(db, topicId, 'Asked child');
      const indicator = await indicatorWithUpdate(db, 'Tag update has it');
      await link(db, indicator.draftId, topicId);
      await db
        .insert(indicatorVersionSubtopic)
        .values({ indicatorVersionId: indicator.draftId, topicId, subtopicId: chosen.id });

      const result = await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: asked.id }],
        AS_ACTOR,
      );

      expect(result).toEqual({ ok: true, tagged: 1 });
      expect(await subtopicIdsOf(db, indicator.publishedId)).toEqual([asked.id]);
      expect(await subtopicIdsOf(db, indicator.draftId)).toEqual([chosen.id]);
      expect(await auditEntriesFor(db, indicator.indicatorId)).toContainEqual(
        expect.objectContaining({
          action: 'indicator.tagged_from_topic',
          changes: expect.objectContaining({
            versionIds: { before: null, after: [indicator.publishedId] },
          }),
        }),
      );
    },
  );

  repositoryTest(
    'refuses a sub-topic of another topic, and tags nothing from the list',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-wrong-child');
      const elsewhere = await newSubtopic(db, await newTopic(db, 'tag-other'), 'Other child');
      const fine = await publishedIndicator(db, 'Tag fine');
      const misplaced = await publishedIndicator(db, 'Tag misplaced');

      const result = await tagIndicators(
        db,
        topicId,
        [
          { indicatorId: fine.indicatorId, subtopicId: null },
          { indicatorId: misplaced.indicatorId, subtopicId: elsewhere.id },
        ],
        AS_ACTOR,
      );

      expect(result).toEqual({ ok: false, reason: 'unknown_subtopic' });
      expect(await topicIdsOf(db, fine.publishedId)).toEqual([]);
    },
  );

  repositoryTest(
    'refuses an indicator never published, naming it, and tags nothing from the list',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-unpublished');
      const fine = await publishedIndicator(db, 'Tag fine too');
      const unpublished = await newDraft(db, 'Tag unpublished');

      const result = await tagIndicators(
        db,
        topicId,
        [
          { indicatorId: fine.indicatorId, subtopicId: null },
          { indicatorId: unpublished.indicatorId, subtopicId: null },
        ],
        AS_ACTOR,
      );

      expect(result).toEqual({
        ok: false,
        reason: 'not_published',
        indicatorIds: [unpublished.indicatorId],
      });
      expect(await topicIdsOf(db, fine.publishedId)).toEqual([]);
      expect(await topicIdsOf(db, unpublished.versionId)).toEqual([]);
    },
  );

  repositoryTest('is not found for a topic that does not exist', async ({ db }) => {
    const indicator = await publishedIndicator(db, 'Tag nowhere');

    expect(
      await tagIndicators(
        db,
        UNKNOWN_ID,
        [{ indicatorId: indicator.indicatorId, subtopicId: null }],
        AS_ACTOR,
      ),
    ).toEqual({ ok: false, reason: 'not_found' });
  });

  repositoryTest(
    "waits for a publisher's save that holds the update, then tags the saved update",
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-waits-save');
      const indicator = await indicatorWithUpdate(db, 'Tag waits save');
      const save = await holdOpen(db, [
        sql`SELECT id FROM indicator_version WHERE id = ${indicator.draftId} FOR NO KEY UPDATE`,
      ]);

      const tagging = tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: null }],
        AS_ACTOR,
      );
      await lockWaited(db);
      await save.release();

      expect(await tagging).toEqual({ ok: true, tagged: 1 });
      expect(await topicIdsOf(db, indicator.draftId)).toEqual([topicId]);
    },
  );

  repositoryTest('waits for a live-data package that holds the tables', async ({ db }) => {
    const topicId = await newTopic(db, 'tag-waits-package');
    const indicator = await publishedIndicator(db, 'Tag waits package');
    const pkg = await holdOpen(db, [
      sql`LOCK TABLE indicator, indicator_version, indicator_version_topic,
        indicator_version_classification IN SHARE ROW EXCLUSIVE MODE`,
    ]);

    const tagging = tagIndicators(
      db,
      topicId,
      [{ indicatorId: indicator.indicatorId, subtopicId: null }],
      AS_ACTOR,
    );
    await lockWaitedOn(db, 'relation');
    await pkg.release();

    expect(await tagging).toEqual({ ok: true, tagged: 1 });
  });
});

describe('untagIndicator', () => {
  repositoryTest(
    'untags the published version and the open update, with their sub-topic placements',
    async ({ db }) => {
      const topicId = await newTopic(db, 'untag-through');
      const child = await newSubtopic(db, topicId, 'Untag child');
      const otherTopicId = await newTopic(db, 'untag-kept');
      const indicator = await indicatorWithUpdate(db, 'Untag through');
      await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: child.id }],
        AS_ACTOR,
      );
      await link(db, indicator.publishedId, otherTopicId);
      await link(db, indicator.draftId, otherTopicId);
      await db
        .update(topic)
        .set({ updatedBy: FAKE_USER_IDS.imrgManager })
        .where(eq(topic.id, topicId));

      const result = await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR);

      expect(result).toEqual({ ok: true, changed: true });
      expect(await topicIdsOf(db, indicator.publishedId)).toEqual([otherTopicId]);
      expect(await topicIdsOf(db, indicator.draftId)).toEqual([otherTopicId]);
      expect(await subtopicIdsOf(db, indicator.publishedId)).toEqual([]);
      expect(await subtopicIdsOf(db, indicator.draftId)).toEqual([]);
      const [entry] = (await auditEntriesFor(db, indicator.indicatorId)).filter(
        ({ action }) => action === 'indicator.untagged_from_topic',
      );
      expect(entry?.changes).toMatchObject({
        topicId: { before: topicId, after: null },
        subtopicIds: { before: [child.id], after: [] },
      });
      expect(
        [...((entry?.changes.versionIds?.before as string[] | undefined) ?? [])].sort(),
      ).toEqual([indicator.publishedId, indicator.draftId].sort());
      expect(await auditEntriesFor(db, topicId)).toContainEqual(
        expect.objectContaining({
          action: 'topic.indicator_untagged',
          changes: {
            indicatorId: { before: indicator.indicatorId, after: null },
            highlighted: { before: false, after: false },
          },
        }),
      );
      expect(await lastEditorOf(db, topicId)).toBe(ACTOR);
    },
  );

  repositoryTest('leaves a superseded version as it was published', async ({ db }) => {
    const topicId = await newTopic(db, 'untag-history');
    const otherTopicId = await newTopic(db, 'untag-history-kept');
    const indicator = await indicatorWithTwoPublications(db, 'Untag history');
    await link(db, indicator.currentId, topicId);
    await link(db, indicator.currentId, otherTopicId);
    await link(db, indicator.supersededId, topicId);

    await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR);

    expect(await topicIdsOf(db, indicator.currentId)).toEqual([otherTopicId]);
    expect(await topicIdsOf(db, indicator.supersededId)).toEqual([topicId]);
  });

  repositoryTest(
    "refuses to untag the indicator's only topic, and changes nothing",
    async ({ db }) => {
      const topicId = await newTopic(db, 'untag-only');
      const indicator = await publishedIndicator(db, 'Untag only');
      await link(db, indicator.publishedId, topicId);

      expect(await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR)).toEqual({
        ok: false,
        reason: 'last_topic',
      });
      expect(await topicIdsOf(db, indicator.publishedId)).toEqual([topicId]);
      expect(await auditEntriesFor(db, topicId)).not.toContainEqual(
        expect.objectContaining({ action: 'topic.indicator_untagged' }),
      );
      expect(await lastEditorOf(db, topicId)).toBe(FAKE_USER_IDS.imrgManager);
    },
  );

  repositoryTest.for(['draft', 'retired'] as const)(
    "refuses to untag the indicator's only live topic, though it also has a %s one",
    async (status, { db }) => {
      const topicId = await newTopic(db, `untag-last-live-${status}`);
      const otherTopicId = await topicNotLive(db, `untag-other-${status}`, status);
      const indicator = await publishedIndicator(db, `Untag last live ${status}`);
      await link(db, indicator.publishedId, topicId);
      await link(db, indicator.publishedId, otherTopicId);

      expect(await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR)).toEqual({
        ok: false,
        reason: 'last_topic',
      });
      expect(await topicIdsOf(db, indicator.publishedId)).toEqual([topicId, otherTopicId].sort());
    },
  );

  repositoryTest.for(['draft', 'retired'] as const)(
    'untags a %s topic from an indicator that keeps a live one',
    async (status, { db }) => {
      const topicId = await topicNotLive(db, `untag-not-live-${status}`, status);
      const liveTopicId = await newTopic(db, `untag-live-kept-${status}`);
      const indicator = await publishedIndicator(db, `Untag not live ${status}`);
      await link(db, indicator.publishedId, topicId);
      await link(db, indicator.publishedId, liveTopicId);

      expect(await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR)).toEqual({
        ok: true,
        changed: true,
      });
      expect(await topicIdsOf(db, indicator.publishedId)).toEqual([liveTopicId]);
    },
  );

  repositoryTest(
    'refuses to untag the only topic an open update has, though the published version has another',
    async ({ db }) => {
      const topicId = await newTopic(db, 'untag-update-only');
      const otherTopicId = await newTopic(db, 'untag-published-other');
      const indicator = await indicatorWithUpdate(db, 'Untag update only');
      await link(db, indicator.publishedId, topicId);
      await link(db, indicator.publishedId, otherTopicId);
      await link(db, indicator.draftId, topicId);

      expect(await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR)).toEqual({
        ok: false,
        reason: 'last_topic',
      });
      expect(await topicIdsOf(db, indicator.publishedId)).toEqual([topicId, otherTopicId].sort());
      expect(await topicIdsOf(db, indicator.draftId)).toEqual([topicId]);
    },
  );

  repositoryTest(
    'changes nothing, and records nothing, for an indicator the topic does not have',
    async ({ db }) => {
      const topicId = await newTopic(db, 'untag-absent');
      const indicator = await publishedIndicator(db, 'Untag absent');

      expect(await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR)).toEqual({
        ok: true,
        changed: false,
      });
      expect(await untagIndicator(db, topicId, UNKNOWN_ID, AS_ACTOR)).toEqual({
        ok: true,
        changed: false,
      });
      expect(await auditEntriesFor(db, topicId)).not.toContainEqual(
        expect.objectContaining({ action: 'topic.indicator_untagged' }),
      );
      expect(await lastEditorOf(db, topicId)).toBe(FAKE_USER_IDS.imrgManager);
    },
  );

  repositoryTest(
    "leaves a never-published indicator's draft as its publisher tagged it",
    async ({ db }) => {
      const topicId = await newTopic(db, 'untag-draft-only');
      const otherTopicId = await newTopic(db, 'untag-draft-only-kept');
      const draft = await newDraft(db, 'Untag draft only');
      await link(db, draft.versionId, topicId);
      await link(db, draft.versionId, otherTopicId);

      expect(await untagIndicator(db, topicId, draft.indicatorId, AS_ACTOR)).toEqual({
        ok: true,
        changed: false,
      });
      expect(await topicIdsOf(db, draft.versionId)).toEqual([topicId, otherTopicId].sort());
      expect(await auditEntriesFor(db, topicId)).not.toContainEqual(
        expect.objectContaining({ action: 'topic.indicator_untagged' }),
      );
      expect(await lastEditorOf(db, topicId)).toBe(FAKE_USER_IDS.imrgManager);
    },
  );

  repositoryTest(
    'leaves a topic that only an open update adds, as the published version does not have it',
    async ({ db }) => {
      const topicId = await newTopic(db, 'untag-update-adds');
      const otherTopicId = await newTopic(db, 'untag-update-adds-kept');
      const indicator = await indicatorWithUpdate(db, 'Untag update adds');
      await link(db, indicator.publishedId, otherTopicId);
      await link(db, indicator.draftId, otherTopicId);
      await link(db, indicator.draftId, topicId);

      expect(await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR)).toEqual({
        ok: true,
        changed: false,
      });
      expect(await topicIdsOf(db, indicator.publishedId)).toEqual([otherTopicId]);
      expect(await topicIdsOf(db, indicator.draftId)).toEqual([topicId, otherTopicId].sort());
      expect(await auditEntriesFor(db, topicId)).not.toContainEqual(
        expect.objectContaining({ action: 'topic.indicator_untagged' }),
      );
    },
  );

  repositoryTest('is not found for a topic that does not exist', async ({ db }) => {
    const indicator = await publishedIndicator(db, 'Untag nowhere');

    expect(await untagIndicator(db, UNKNOWN_ID, indicator.indicatorId, AS_ACTOR)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});

describe('connected as internal_api', () => {
  it('tags and untags an indicator through the repository', async () => {
    const testDb = await createTestDb({ template: 'core' });
    const apiDb = testDb.connectDb({ login: apiLogin('internal_api') });

    try {
      const topicId = await newTopic(testDb.db, 'api-tagging');
      const child = await newSubtopic(testDb.db, topicId, 'API child');
      const otherTopicId = await newTopic(testDb.db, 'api-tagging-kept');
      const indicator = await indicatorWithUpdate(testDb.db, 'API tagging');
      await link(testDb.db, indicator.publishedId, otherTopicId);
      await link(testDb.db, indicator.draftId, otherTopicId);

      expect(await listTaggableIndicators(apiDb, topicId)).toContainEqual({
        id: indicator.indicatorId,
        name: 'API tagging',
      });
      expect(
        await tagIndicators(
          apiDb,
          topicId,
          [{ indicatorId: indicator.indicatorId, subtopicId: child.id }],
          AS_ACTOR,
        ),
      ).toEqual({ ok: true, tagged: 1 });
      expect(await listTopicIndicators(apiDb, topicId)).toEqual([
        { id: indicator.indicatorId, name: 'API tagging', highlighted: false },
      ]);
      expect(
        await setIndicatorHighlighted(apiDb, topicId, indicator.indicatorId, true, AS_ACTOR),
      ).toEqual({ ok: true, changed: true });
      expect(
        await setIndicatorHighlighted(apiDb, topicId, indicator.indicatorId, false, AS_ACTOR),
      ).toEqual({ ok: true, changed: true });
      await setIndicatorHighlighted(apiDb, topicId, indicator.indicatorId, true, AS_ACTOR);
      expect(await untagIndicator(apiDb, topicId, indicator.indicatorId, AS_ACTOR)).toEqual({
        ok: true,
        changed: true,
      });
      expect(
        await testDb.db
          .select()
          .from(indicatorVersionTopic)
          .where(
            and(
              eq(indicatorVersionTopic.topicId, topicId),
              eq(indicatorVersionTopic.indicatorVersionId, indicator.draftId),
            ),
          ),
      ).toEqual([]);
    } finally {
      await testDb.drop();
    }
  });
});

describe('setIndicatorHighlighted', () => {
  repositoryTest(
    'highlights a tagged indicator, records it on the topic and marks the topic edited',
    async ({ db }) => {
      const topicId = await newTopic(db, 'highlight');
      const indicator = await publishedIndicator(db, 'Highlight me');
      await link(db, indicator.publishedId, topicId);

      const result = await setIndicatorHighlighted(
        db,
        topicId,
        indicator.indicatorId,
        true,
        AS_ACTOR,
      );

      expect(result).toEqual({ ok: true, changed: true });
      expect(await highlightedIn(db, topicId)).toEqual([indicator.indicatorId]);
      expect(await auditEntriesFor(db, topicId)).toContainEqual(
        expect.objectContaining({
          action: 'topic.indicator_highlighted',
          actorId: ACTOR,
          changes: { indicatorId: { before: null, after: indicator.indicatorId } },
        }),
      );
      expect(await lastEditorOf(db, topicId)).toBe(ACTOR);
    },
  );

  repositoryTest('changes nothing, and records nothing, when it already stands', async ({ db }) => {
    const topicId = await newTopic(db, 'highlight-again');
    const indicator = await publishedIndicator(db, 'Highlight again');
    await link(db, indicator.publishedId, topicId);
    await db.insert(topicHighlight).values({ topicId, indicatorId: indicator.indicatorId });

    expect(
      await setIndicatorHighlighted(db, topicId, indicator.indicatorId, true, AS_ACTOR),
    ).toEqual({ ok: true, changed: false });
    expect(await auditEntriesFor(db, topicId)).not.toContainEqual(
      expect.objectContaining({ action: 'topic.indicator_highlighted' }),
    );
    expect(await lastEditorOf(db, topicId)).toBe(FAKE_USER_IDS.imrgManager);
  });

  repositoryTest(
    'refuses an indicator whose published version does not have the topic',
    async ({ db }) => {
      const topicId = await newTopic(db, 'highlight-untagged');
      const indicator = await indicatorWithUpdate(db, 'Highlight untagged');
      // Only the open update has the topic, which is not live yet.
      await link(db, indicator.draftId, topicId);

      expect(
        await setIndicatorHighlighted(db, topicId, indicator.indicatorId, true, AS_ACTOR),
      ).toEqual({ ok: false, reason: 'not_tagged' });
      expect(await highlightedIn(db, topicId)).toEqual([]);
    },
  );

  repositoryTest('unhighlights, recording it on the topic', async ({ db }) => {
    const topicId = await newTopic(db, 'unhighlight');
    const indicator = await publishedIndicator(db, 'Unhighlight me');
    await link(db, indicator.publishedId, topicId);
    await db.insert(topicHighlight).values({ topicId, indicatorId: indicator.indicatorId });

    expect(
      await setIndicatorHighlighted(db, topicId, indicator.indicatorId, false, AS_ACTOR),
    ).toEqual({ ok: true, changed: true });
    expect(await highlightedIn(db, topicId)).toEqual([]);
    expect(await auditEntriesFor(db, topicId)).toContainEqual(
      expect.objectContaining({
        action: 'topic.indicator_unhighlighted',
        changes: { indicatorId: { before: indicator.indicatorId, after: null } },
      }),
    );
  });

  repositoryTest(
    'unhighlights an indicator the topic no longer has, clearing the hidden highlight',
    async ({ db }) => {
      const topicId = await newTopic(db, 'unhighlight-untagged');
      const indicator = await publishedIndicator(db, 'Unhighlight untagged');
      await db.insert(topicHighlight).values({ topicId, indicatorId: indicator.indicatorId });

      expect(
        await setIndicatorHighlighted(db, topicId, indicator.indicatorId, false, AS_ACTOR),
      ).toEqual({ ok: true, changed: true });
      expect(await highlightedIn(db, topicId)).toEqual([]);
    },
  );

  repositoryTest('answers not_found for a topic that does not exist', async ({ db }) => {
    const indicator = await publishedIndicator(db, 'Highlight nowhere');

    expect(
      await setIndicatorHighlighted(db, UNKNOWN_ID, indicator.indicatorId, true, AS_ACTOR),
    ).toEqual({ ok: false, reason: 'not_found' });
  });

  repositoryTest('drops the highlight when the indicator is untagged', async ({ db }) => {
    const topicId = await newTopic(db, 'untag-highlighted');
    const otherTopicId = await newTopic(db, 'untag-highlighted-kept');
    const indicator = await publishedIndicator(db, 'Untag highlighted');
    await link(db, indicator.publishedId, topicId);
    await link(db, indicator.publishedId, otherTopicId);
    await db.insert(topicHighlight).values({ topicId, indicatorId: indicator.indicatorId });

    await untagIndicator(db, topicId, indicator.indicatorId, AS_ACTOR);

    expect(await highlightedIn(db, topicId)).toEqual([]);
    expect(await auditEntriesFor(db, topicId)).toContainEqual(
      expect.objectContaining({
        action: 'topic.indicator_untagged',
        changes: expect.objectContaining({ highlighted: { before: true, after: false } }),
      }),
    );
  });

  repositoryTest(
    'brings back a highlight left from before an update dropped the topic, as a publisher re-adding the topic would',
    async ({ db }) => {
      const topicId = await newTopic(db, 'tag-stale-highlight');
      const indicator = await publishedIndicator(db, 'Stale highlight');
      await db.insert(topicHighlight).values({ topicId, indicatorId: indicator.indicatorId });

      await tagIndicators(
        db,
        topicId,
        [{ indicatorId: indicator.indicatorId, subtopicId: null }],
        AS_ACTOR,
      );

      expect(await listTopicIndicators(db, topicId)).toEqual([
        expect.objectContaining({ id: indicator.indicatorId, highlighted: true }),
      ]);
    },
  );
});
