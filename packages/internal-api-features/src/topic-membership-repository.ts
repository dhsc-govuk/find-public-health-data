import { type Database, schema } from '@fphd/db';
import { type Actor, type AuditEntry, recordAudit } from '@fphd/db/audit-log';
import { and, asc, desc, eq, exists, inArray, notExists, type SQL, sql } from 'drizzle-orm';

import type { Transaction } from './indicator-repository-sql.ts';

const {
  currentPublishedVersion,
  indicator,
  indicatorVersion,
  indicatorVersionSubtopic,
  indicatorVersionTopic,
  isUnpublished,
  subtopic,
  topic,
  topicHighlight,
} = schema;

/** An indicator as the topic's Indicators tab names it: by its published version's name. */
export interface TopicIndicatorRow {
  id: string;
  name: string;
}

/** One indicator to tag to the topic, and the topic's sub-topic to place it under, if any. */
export interface TopicIndicatorTag {
  indicatorId: string;
  subtopicId: string | null;
}

export type TagIndicatorsResult =
  | { ok: true; tagged: number }
  | { ok: false; reason: 'not_found' | 'unknown_subtopic' }
  | { ok: false; reason: 'not_published'; indicatorIds: string[] };

export type UntagIndicatorResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: 'not_found' | 'last_topic' };

/** An indicator on the topic's Indicators tab, and whether the topic highlights it. */
export interface TopicTaggedIndicatorRow extends TopicIndicatorRow {
  highlighted: boolean;
}

export type HighlightIndicatorResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: 'not_found' | 'not_tagged' };

async function topicExists(db: Database, topicId: string): Promise<boolean> {
  const [found] = await db.select({ id: topic.id }).from(topic).where(eq(topic.id, topicId));
  return found !== undefined;
}

/** The topic link of the current published version in the outer query, if it has one. */
function publishedTopicLink(db: Database | Transaction, topicId: string) {
  return db
    .select({ one: sql`1` })
    .from(indicatorVersionTopic)
    .where(
      and(
        eq(indicatorVersionTopic.indicatorVersionId, currentPublishedVersion.id),
        eq(indicatorVersionTopic.topicId, topicId),
      ),
    );
}

/** Published indicators, named by their published versions and ordered by name. */
function publishedIndicators(db: Database, where: SQL): Promise<TopicIndicatorRow[]> {
  return db
    .select({ id: currentPublishedVersion.indicatorId, name: indicatorVersion.name })
    .from(currentPublishedVersion)
    .innerJoin(indicatorVersion, eq(indicatorVersion.id, currentPublishedVersion.id))
    .where(where)
    .orderBy(asc(indicatorVersion.name), asc(currentPublishedVersion.indicatorId));
}

/**
 * The indicators tagged to the topic, by their published versions, highlighted ones first and then
 * by name. Undefined when there is no such topic. The tables are read rather than the published
 * views, which leave out a topic that is not live, so the tab lists the same indicators whatever
 * the topic's status.
 */
export async function listTopicIndicators(
  db: Database,
  topicId: string,
): Promise<TopicTaggedIndicatorRow[] | undefined> {
  if (!(await topicExists(db, topicId))) return undefined;

  const highlighted = exists(
    db
      .select({ one: sql`1` })
      .from(topicHighlight)
      .where(
        and(
          eq(topicHighlight.topicId, topicId),
          eq(topicHighlight.indicatorId, currentPublishedVersion.indicatorId),
        ),
      ),
  );
  return db
    .select({
      id: currentPublishedVersion.indicatorId,
      name: indicatorVersion.name,
      highlighted: sql<boolean>`${highlighted}`,
    })
    .from(currentPublishedVersion)
    .innerJoin(indicatorVersion, eq(indicatorVersion.id, currentPublishedVersion.id))
    .where(exists(publishedTopicLink(db, topicId)))
    .orderBy(
      desc(highlighted),
      asc(indicatorVersion.name),
      asc(currentPublishedVersion.indicatorId),
    );
}

/**
 * The published indicators the topic could be given: those whose published version is not tagged
 * to it, ordered by name. Undefined when there is no such topic. An indicator that has never been
 * published gets its topics from the publisher's Tagging task instead.
 */
export async function listTaggableIndicators(
  db: Database,
  topicId: string,
): Promise<TopicIndicatorRow[] | undefined> {
  if (!(await topicExists(db, topicId))) return undefined;

  return publishedIndicators(db, notExists(publishedTopicLink(db, topicId)));
}

/**
 * Locks the topic row so that writes to one topic's indicators run one at a time, and so that a
 * sub-topic cannot be removed while a tag places an indicator under it. FOR NO KEY UPDATE, not FOR
 * UPDATE: a publisher's Tagging save holds its draft's row and then inserts a topic link, whose
 * foreign key takes FOR KEY SHARE on this row. FOR UPDATE would block that while this waits for
 * the draft, and the two would deadlock. False when there is no such topic.
 */
async function lockTopic(tx: Transaction, topicId: string): Promise<boolean> {
  const [locked] = await tx
    .select({ id: topic.id })
    .from(topic)
    .where(eq(topic.id, topicId))
    .for('no key update');

  return locked !== undefined;
}

/**
 * Takes the table locks the topic links' writes need before any row lock. The first three,
 * starting with `indicator`, which the write does not change, are in the order a live-data package
 * locks them. The package does not lock `indicator_version_subtopic`, which comes last: its
 * cascades into that table take ROW EXCLUSIVE mode, which does not conflict with this lock. A
 * package holds its tables in SHARE ROW EXCLUSIVE mode and then updates versions. If the write
 * locked a draft's row first, the package could hold the tables while it waits for that row, while
 * the write waits for the tables, and the two would deadlock. With the tables taken first, a
 * package that has them makes this wait, and one that starts later waits for the write.
 *
 * Taking `indicator` first matters when a scheduled publication is also running: it locks its
 * version's row and then `indicator`. Without it, a package could take `indicator` and queue for
 * `indicator_version` behind this write, which waits for the publication's row, while the
 * publication waits for `indicator` behind the package.
 */
async function lockTables(tx: Transaction): Promise<void> {
  await tx.execute(
    sql`LOCK TABLE ${indicator}, ${indicatorVersion}, ${indicatorVersionTopic}, ${indicatorVersionSubtopic} IN ROW EXCLUSIVE MODE`,
  );
}

/** The versions a tag or untag changes: the current published one and the unpublished one. */
interface IndicatorVersions {
  indicatorId: string;
  publishedId: string | undefined;
  draftId: string | undefined;
}

/**
 * Locks the indicator's unpublished version, a draft or a scheduled one, and then reads which
 * version is published.
 *
 * The draft's row is the lock a publisher's save and a workflow step take before they read the
 * draft, so a Tagging save that has not yet replaced the draft's topics waits for this write and
 * then finds its page out of date. The published version is read after the lock, so a publication
 * that lands first is seen, and this write goes to the version it made live.
 *
 * Opening an update is not covered. It copies the published version's topics from a snapshot taken
 * before its draft exists, so a tag that commits between that snapshot and the draft's insert is
 * on the published version but not on the new draft, and the update's publication drops it. The
 * window is a few milliseconds of one request.
 */
async function lockVersions(tx: Transaction, indicatorId: string): Promise<IndicatorVersions> {
  const [draft] = await tx
    .select({ id: indicatorVersion.id })
    .from(indicatorVersion)
    .where(
      and(eq(indicatorVersion.indicatorId, indicatorId), isUnpublished(indicatorVersion.status)),
    )
    .for('no key update');
  const [published] = await tx
    .select({ id: currentPublishedVersion.id })
    .from(currentPublishedVersion)
    .where(eq(currentPublishedVersion.indicatorId, indicatorId));

  return { indicatorId, publishedId: published?.id, draftId: draft?.id };
}

function versionIdsOf({ publishedId, draftId }: IndicatorVersions): string[] {
  return [publishedId, draftId].filter((id) => id !== undefined);
}

/** Marks the topic as changed by the actor, so the dashboard's Last edited covers its indicators. */
async function touchTopic(tx: Transaction, topicId: string, actor: Actor): Promise<void> {
  await tx
    .update(topic)
    .set({
      updatedAt: sql`greatest(now(), ${topic.updatedAt} + interval '1 millisecond')`,
      updatedBy: actor.userId,
    })
    .where(eq(topic.id, topicId));
}

async function subtopicsInTopic(
  tx: Transaction,
  topicId: string,
  subtopicIds: string[],
): Promise<boolean> {
  if (subtopicIds.length === 0) return true;

  const found = await tx
    .select({ id: subtopic.id })
    .from(subtopic)
    .where(and(eq(subtopic.topicId, topicId), inArray(subtopic.id, subtopicIds)));

  return found.length === subtopicIds.length;
}

/** Which of the versions already have the topic. */
async function versionsLinkedTo(
  tx: Transaction,
  topicId: string,
  versionIds: readonly string[],
): Promise<string[]> {
  const rows = await tx
    .select({ versionId: indicatorVersionTopic.indicatorVersionId })
    .from(indicatorVersionTopic)
    .where(
      and(
        eq(indicatorVersionTopic.topicId, topicId),
        inArray(indicatorVersionTopic.indicatorVersionId, [...versionIds]),
      ),
    );
  return rows.map(({ versionId }) => versionId);
}

/**
 * Tags each indicator to the topic, and places it under the sub-topic it names, on its current
 * published version and on its unpublished version if it has one. Both versions get the same
 * change, so an open update's changes against the published version stay as they were, and the tag
 * survives the update's publication. An indicator whose published version already has the topic
 * is already tagged and is left as it is, and so is an unpublished version that already has it,
 * with the sub-topics its publisher chose.
 *
 * Refuses the whole list when the topic does not exist, when a sub-topic is not one of the
 * topic's, or when an indicator has never been published.
 */
export async function tagIndicators(
  db: Database,
  topicId: string,
  tags: readonly TopicIndicatorTag[],
  actor: Actor,
): Promise<TagIndicatorsResult> {
  return db.transaction(async (tx) => {
    if (!(await lockTopic(tx, topicId))) return { ok: false, reason: 'not_found' };

    const subtopicIds = [
      ...new Set(tags.flatMap(({ subtopicId }) => (subtopicId === null ? [] : [subtopicId]))),
    ];
    if (!(await subtopicsInTopic(tx, topicId, subtopicIds))) {
      return { ok: false, reason: 'unknown_subtopic' };
    }

    await lockTables(tx);

    // Indicators are locked in id order, so two writes that share indicators cannot deadlock.
    const ordered = [...tags].sort((a, b) => a.indicatorId.localeCompare(b.indicatorId));
    const versions: IndicatorVersions[] = [];
    for (const { indicatorId } of ordered) versions.push(await lockVersions(tx, indicatorId));

    const unpublished = versions.filter(({ publishedId }) => publishedId === undefined);
    if (unpublished.length > 0) {
      return {
        ok: false,
        reason: 'not_published',
        indicatorIds: unpublished.map(({ indicatorId }) => indicatorId),
      };
    }

    const entries: AuditEntry[] = [];
    const tagged: string[] = [];
    for (const [index, { indicatorId, subtopicId }] of ordered.entries()) {
      const indicatorVersions = versions[index] as IndicatorVersions;
      const linked = await versionsLinkedTo(tx, topicId, versionIdsOf(indicatorVersions));
      if (linked.includes(indicatorVersions.publishedId as string)) continue;

      const versionIds = versionIdsOf(indicatorVersions).filter((id) => !linked.includes(id));
      await tx
        .insert(indicatorVersionTopic)
        .values(versionIds.map((indicatorVersionId) => ({ indicatorVersionId, topicId })));
      if (subtopicId !== null) {
        await tx
          .insert(indicatorVersionSubtopic)
          .values(
            versionIds.map((indicatorVersionId) => ({ indicatorVersionId, topicId, subtopicId })),
          );
      }
      tagged.push(indicatorId);
      entries.push({
        action: 'indicator.tagged_from_topic',
        entityId: indicatorId,
        changes: {
          topicId: { before: null, after: topicId },
          subtopicId: { before: null, after: subtopicId },
          versionIds: { before: null, after: versionIds },
        },
      });
    }

    if (tagged.length > 0) {
      entries.push({
        action: 'topic.indicators_tagged',
        entityId: topicId,
        changes: { indicatorIds: { before: null, after: tagged } },
      });
      await recordAudit(tx, actor, entries);
      await touchTopic(tx, topicId, actor);
    }

    return { ok: true, tagged: tagged.length };
  });
}

/**
 * Whether untagging would leave any of the versions that have the topic without a live topic. Only
 * a live topic puts the indicator on a public topic page, so a draft or retired topic beside this
 * one does not count.
 */
async function topicIsLastLiveOf(
  tx: Transaction,
  topicId: string,
  versionIds: readonly string[],
): Promise<boolean> {
  const stranded = await tx
    .select({ versionId: indicatorVersionTopic.indicatorVersionId })
    .from(indicatorVersionTopic)
    .innerJoin(topic, eq(topic.id, indicatorVersionTopic.topicId))
    .where(inArray(indicatorVersionTopic.indicatorVersionId, [...versionIds]))
    .groupBy(indicatorVersionTopic.indicatorVersionId)
    .having(
      sql`bool_or(${indicatorVersionTopic.topicId} = ${topicId}) AND NOT bool_or(${indicatorVersionTopic.topicId} <> ${topicId} AND ${topic.publishedAt} IS NOT NULL AND ${topic.retiredAt} IS NULL)`,
    );
  return stranded.length > 0;
}

/**
 * Untags the indicator from the topic on its current published version and on its unpublished
 * version if it has one, with its placements under the topic's sub-topics, which cascade from the
 * topic link. The published version says whether the indicator is tagged, as it does for tagging
 * and for the topic's Indicators tab. Untagging an indicator whose published version does not have
 * the topic changes nothing, so a never-published indicator's draft, and a topic an open update
 * adds, stay as their publisher left them.
 *
 * Refuses when either version would be left with no live topic: an indicator is published under
 * at least one topic, an update left with none could not be submitted, and an indicator with only
 * draft or retired topics appears on no public topic page.
 */
export async function untagIndicator(
  db: Database,
  topicId: string,
  indicatorId: string,
  actor: Actor,
): Promise<UntagIndicatorResult> {
  return db.transaction(async (tx) => {
    if (!(await lockTopic(tx, topicId))) return { ok: false, reason: 'not_found' };

    await lockTables(tx);

    const versions = await lockVersions(tx, indicatorId);
    const { publishedId } = versions;
    if (publishedId === undefined) return { ok: true, changed: false };
    if ((await versionsLinkedTo(tx, topicId, [publishedId])).length === 0) {
      return { ok: true, changed: false };
    }

    const versionIds = versionIdsOf(versions);
    if (await topicIsLastLiveOf(tx, topicId, versionIds)) {
      return { ok: false, reason: 'last_topic' };
    }

    const placements = await tx
      .selectDistinct({ subtopicId: indicatorVersionSubtopic.subtopicId })
      .from(indicatorVersionSubtopic)
      .where(
        and(
          eq(indicatorVersionSubtopic.topicId, topicId),
          inArray(indicatorVersionSubtopic.indicatorVersionId, versionIds),
        ),
      )
      .orderBy(asc(indicatorVersionSubtopic.subtopicId));
    const unlinked = await tx
      .delete(indicatorVersionTopic)
      .where(
        and(
          eq(indicatorVersionTopic.topicId, topicId),
          inArray(indicatorVersionTopic.indicatorVersionId, versionIds),
        ),
      )
      .returning({ versionId: indicatorVersionTopic.indicatorVersionId });

    if (unlinked.length === 0) return { ok: true, changed: false };

    // A highlight is of an indicator the topic has, so it goes with the tag.
    const unhighlighted = await tx
      .delete(topicHighlight)
      .where(and(eq(topicHighlight.topicId, topicId), eq(topicHighlight.indicatorId, indicatorId)))
      .returning({ indicatorId: topicHighlight.indicatorId });

    await recordAudit(tx, actor, [
      {
        action: 'indicator.untagged_from_topic',
        entityId: indicatorId,
        changes: {
          topicId: { before: topicId, after: null },
          subtopicIds: { before: placements.map(({ subtopicId }) => subtopicId), after: [] },
          versionIds: { before: unlinked.map(({ versionId }) => versionId), after: null },
        },
      },
      {
        action: 'topic.indicator_untagged',
        entityId: topicId,
        changes: {
          indicatorId: { before: indicatorId, after: null },
          highlighted: { before: unhighlighted.length > 0, after: false },
        },
      },
    ]);
    await touchTopic(tx, topicId, actor);

    return { ok: true, changed: true };
  });
}

/**
 * Highlights the indicator on the topic's page, or stops highlighting it. Only an indicator whose
 * published version has the topic can be highlighted; one that is no longer tagged can still be
 * unhighlighted. There is no limit on how many a topic highlights. Writes on one topic run one at
 * a time, under its row lock, so an untag cannot slip between the check and the highlight.
 */
export async function setIndicatorHighlighted(
  db: Database,
  topicId: string,
  indicatorId: string,
  highlighted: boolean,
  actor: Actor,
): Promise<HighlightIndicatorResult> {
  return db.transaction(async (tx) => {
    if (!(await lockTopic(tx, topicId))) return { ok: false, reason: 'not_found' };

    const changed = highlighted
      ? await highlight(tx, topicId, indicatorId)
      : await unhighlight(tx, topicId, indicatorId);
    if (changed === 'not_tagged') return { ok: false, reason: 'not_tagged' };
    if (!changed) return { ok: true, changed: false };

    await recordAudit(tx, actor, [
      {
        action: highlighted ? 'topic.indicator_highlighted' : 'topic.indicator_unhighlighted',
        entityId: topicId,
        changes: {
          indicatorId: {
            before: highlighted ? null : indicatorId,
            after: highlighted ? indicatorId : null,
          },
        },
      },
    ]);
    await touchTopic(tx, topicId, actor);

    return { ok: true, changed: true };
  });
}

async function highlight(
  tx: Transaction,
  topicId: string,
  indicatorId: string,
): Promise<boolean | 'not_tagged'> {
  const [tagged] = await tx
    .select({ one: sql`1` })
    .from(currentPublishedVersion)
    .where(
      and(
        eq(currentPublishedVersion.indicatorId, indicatorId),
        exists(publishedTopicLink(tx, topicId)),
      ),
    );
  if (tagged === undefined) return 'not_tagged';

  const inserted = await tx
    .insert(topicHighlight)
    .values({ topicId, indicatorId })
    .onConflictDoNothing()
    .returning({ indicatorId: topicHighlight.indicatorId });
  return inserted.length > 0;
}

async function unhighlight(tx: Transaction, topicId: string, indicatorId: string) {
  const deleted = await tx
    .delete(topicHighlight)
    .where(and(eq(topicHighlight.topicId, topicId), eq(topicHighlight.indicatorId, indicatorId)))
    .returning({ indicatorId: topicHighlight.indicatorId });
  return deleted.length > 0;
}
