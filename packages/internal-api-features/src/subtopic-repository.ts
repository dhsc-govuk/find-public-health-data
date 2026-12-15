import { type Database, schema } from '@fphd/db';
import { type Actor, changesBetween, listChanges, recordAudit } from '@fphd/db/audit-log';
import { and, asc, eq, sql } from 'drizzle-orm';

import type { EditPrecondition } from './edit-version.ts';
import { type Transaction, violatesConstraint } from './indicator-repository-sql.ts';

const { indicatorVersionSubtopic, subtopic, topic } = schema;

export type SubtopicRow = typeof subtopic.$inferSelect;

/** What the add and rename forms write. The slug comes from the name. */
export type SubtopicUpdate = Pick<SubtopicRow, 'slug' | 'title'>;

export type CreateSubtopicResult =
  | { ok: true; subtopic: SubtopicRow }
  | { ok: false; reason: 'not_found' | 'slug_taken' };

export type UpdateSubtopicResult =
  | { ok: true; subtopic: SubtopicRow; changed: boolean }
  | { ok: false; reason: 'not_found' | 'slug_taken' }
  | { ok: false; reason: 'changed'; version: string };

export type DeleteSubtopicResult = { ok: true } | { ok: false; reason: 'not_found' };

/** Within a topic, a sub-topic's slug is unique, so two sub-topics cannot share a name. */
const SLUG_UNIQUE = 'subtopic_topic_slug_unique';

/** Thrown inside a write's transaction to roll it back when the topic does not exist. */
class TopicNotFound extends Error {}

/** The topic's sub-topics, ordered by name. */
export async function listSubtopics(db: Database, topicId: string): Promise<SubtopicRow[]> {
  return db
    .select()
    .from(subtopic)
    .where(eq(subtopic.topicId, topicId))
    .orderBy(asc(subtopic.title));
}

/**
 * Marks the topic as changed by the actor, so the topic dashboard's Last edited covers its
 * sub-topics. Locks the topic row first, so writes to one topic's sub-topics run one at a time.
 */
async function touchTopic(tx: Transaction, topicId: string, actor: Actor): Promise<void> {
  const [touched] = await tx
    .update(topic)
    .set({
      updatedAt: sql`greatest(now(), ${topic.updatedAt} + interval '1 millisecond')`,
      updatedBy: actor.userId,
    })
    .where(eq(topic.id, topicId))
    .returning({ id: topic.id });

  if (touched === undefined) throw new TopicNotFound();
}

/**
 * Locks the topic row before any of its sub-topics, as `touchTopic` does for a create, so every
 * write to a topic's sub-topics takes its locks in the same order and two at once cannot
 * deadlock. False when there is no such topic.
 */
async function lockTopic(tx: Transaction, topicId: string): Promise<boolean> {
  const [locked] = await tx
    .select({ id: topic.id })
    .from(topic)
    .where(eq(topic.id, topicId))
    .for('update');

  return locked !== undefined;
}

export async function createSubtopic(
  db: Database,
  topicId: string,
  { slug, title }: SubtopicUpdate,
  actor: Actor,
): Promise<CreateSubtopicResult> {
  try {
    return await db.transaction(async (tx) => {
      await touchTopic(tx, topicId, actor);

      const [created] = await tx.insert(subtopic).values({ topicId, slug, title }).returning();

      if (created === undefined) throw new Error('createSubtopic inserted no row');

      await recordAudit(tx, actor, [
        {
          action: 'subtopic.created',
          entityId: created.id,
          changes: changesBetween(null, created),
        },
      ]);

      return { ok: true, subtopic: created };
    });
  } catch (error) {
    if (error instanceof TopicNotFound) return { ok: false, reason: 'not_found' };
    if (violatesConstraint(error, SLUG_UNIQUE)) return { ok: false, reason: 'slug_taken' };
    throw error;
  }
}

/**
 * Renames the sub-topic, unless it has changed since the form was shown. The sub-topic is
 * addressed through its topic, so an id from another topic is not found.
 */
export async function updateSubtopic(
  db: Database,
  topicId: string,
  subtopicId: string,
  submitted: SubtopicUpdate,
  actor: Actor,
  precondition: EditPrecondition<SubtopicRow>,
): Promise<UpdateSubtopicResult> {
  try {
    return await db.transaction(async (tx) => {
      if (!(await lockTopic(tx, topicId))) return { ok: false, reason: 'not_found' };

      const [current] = await tx
        .select()
        .from(subtopic)
        .where(and(eq(subtopic.id, subtopicId), eq(subtopic.topicId, topicId)))
        .for('update');

      if (current === undefined) return { ok: false, reason: 'not_found' };

      const version = precondition.versionOf(current);
      if (version !== precondition.version) return { ok: false, reason: 'changed', version };

      if (current.title === submitted.title) return { ok: true, subtopic: current, changed: false };

      await touchTopic(tx, topicId, actor);

      const [updated] = await tx
        .update(subtopic)
        .set({
          slug: submitted.slug,
          title: submitted.title,
          updatedAt: sql`greatest(now(), ${subtopic.updatedAt} + interval '1 millisecond')`,
        })
        .where(eq(subtopic.id, subtopicId))
        .returning();

      if (updated === undefined) {
        // The row is locked, so a miss means the update matched something other than the row read.
        throw new Error(`updateSubtopic locked sub-topic ${subtopicId} but updated no row`);
      }

      await recordAudit(tx, actor, [
        {
          action: 'subtopic.updated',
          entityId: subtopicId,
          changes: changesBetween(current, updated),
        },
      ]);

      return { ok: true, subtopic: updated, changed: true };
    });
  } catch (error) {
    if (error instanceof TopicNotFound) return { ok: false, reason: 'not_found' };
    if (violatesConstraint(error, SLUG_UNIQUE)) return { ok: false, reason: 'slug_taken' };
    throw error;
  }
}

/**
 * Removes the sub-topic and every placement of an indicator in it, on every version, published
 * ones included: a removed sub-topic leaves no trace on any page. The indicators stay in the
 * topic. The audit entry lists the versions whose placements went.
 */
export async function deleteSubtopic(
  db: Database,
  topicId: string,
  subtopicId: string,
  actor: Actor,
): Promise<DeleteSubtopicResult> {
  return db.transaction(async (tx) => {
    if (!(await lockTopic(tx, topicId))) return { ok: false, reason: 'not_found' };

    const [current] = await tx
      .select()
      .from(subtopic)
      .where(and(eq(subtopic.id, subtopicId), eq(subtopic.topicId, topicId)))
      .for('update');

    if (current === undefined) return { ok: false, reason: 'not_found' };

    await touchTopic(tx, topicId, actor);

    const placements = await tx
      .delete(indicatorVersionSubtopic)
      .where(eq(indicatorVersionSubtopic.subtopicId, subtopicId))
      .returning({ indicatorVersionId: indicatorVersionSubtopic.indicatorVersionId });

    await tx.delete(subtopic).where(eq(subtopic.id, subtopicId));

    const versionIds = placements.map(({ indicatorVersionId }) => indicatorVersionId).sort();

    await recordAudit(tx, actor, [
      {
        action: 'subtopic.deleted',
        entityId: subtopicId,
        changes: {
          ...changesBetween(current, null),
          ...(versionIds.length
            ? listChanges({ indicatorVersionIds: versionIds }, { indicatorVersionIds: [] })
            : {}),
        },
      },
    ]);

    return { ok: true };
  });
}
