import { type Database, schema } from '@fphd/db';
import { type Actor, changesBetween, listChanges, recordAudit } from '@fphd/db/audit-log';
import { asc, countDistinct, eq, getTableColumns, sql } from 'drizzle-orm';

import type { EditPrecondition } from './edit-version.ts';
import { violatesConstraint } from './indicator-repository-sql.ts';

const { appUser, indicatorVersion, indicatorVersionTopic, subtopic, topic, topicSlug } = schema;

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** A topic row with its writers, which only the internal surface reads. */
export type TopicRow = typeof topic.$inferSelect;

/** A topic with the display name of whoever last changed it, as the topic pages show it. */
export type TopicWithEditor = TopicRow & { lastEditedBy: string };

function selectTopicsWithEditor(db: Database) {
  return db
    .select({ ...getTableColumns(topic), lastEditedBy: appUser.displayName })
    .from(topic)
    .innerJoin(appUser, eq(appUser.id, topic.updatedBy));
}

/** Every topic, ordered by name. */
export async function listTopicsWithEditor(db: Database): Promise<TopicWithEditor[]> {
  return selectTopicsWithEditor(db).orderBy(asc(topic.title));
}

/** Writes address a topic by id rather than slug, because the slug is itself editable. */
export async function getTopicById(db: Database, id: string): Promise<TopicWithEditor | undefined> {
  const rows = await selectTopicsWithEditor(db).where(eq(topic.id, id));
  return rows[0];
}

export type TopicUpdate = Pick<TopicRow, 'slug' | 'title'>;

export type CreateTopicResult = { ok: true; topic: TopicRow } | { ok: false; reason: 'slug_taken' };

export type UpdateTopicResult =
  | { ok: true; topic: TopicRow; changed: boolean }
  | { ok: false; reason: 'not_found' | 'slug_taken' }
  | { ok: false; reason: 'changed'; version: string };

export type DeleteTopicResult = { ok: true } | { ok: false; reason: 'not_found' | 'in_use' };

const UNIQUE_VIOLATION = '23505';

/** Thrown inside a write's transaction to roll it back when another topic carried the slug. */
class SlugTaken extends Error {}

/**
 * Adds the slug to those the topic has carried. A topic may return to one of its own earlier
 * slugs, but never take one another topic has carried, so that topic's old links keep working.
 */
async function recordSlug(tx: Transaction, topicId: string, slug: string): Promise<void> {
  await tx.insert(topicSlug).values({ slug, topicId }).onConflictDoNothing();

  const [owner] = await tx
    .select({ topicId: topicSlug.topicId })
    .from(topicSlug)
    .where(eq(topicSlug.slug, slug));

  if (owner?.topicId !== topicId) throw new SlugTaken();
}

/** Drizzle wraps the driver error, so the SQLSTATE is on a `cause` rather than the error thrown. */
function isUniqueViolation(error: unknown): boolean {
  for (let current = error; current !== null && current !== undefined; ) {
    if (typeof current !== 'object') return false;
    if ('code' in current && (current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
    current = (current as { cause?: unknown }).cause;
  }

  return false;
}

/** Indicators with any version, draft or published, linked to the topic: what blocks a delete. */
export async function countLinkedIndicators(db: Database, id: string): Promise<number> {
  const [row] = await db
    .select({ count: countDistinct(indicatorVersion.indicatorId) })
    .from(indicatorVersionTopic)
    .innerJoin(indicatorVersion, eq(indicatorVersion.id, indicatorVersionTopic.indicatorVersionId))
    .where(eq(indicatorVersionTopic.topicId, id));

  return row?.count ?? 0;
}

function matches(current: TopicRow, update: TopicUpdate): boolean {
  return current.slug === update.slug && current.title === update.title;
}

/**
 * The row lock makes the version and unchanged checks safe. Without it, two saves at once
 * could both read the old row, and the later one would overwrite the earlier. Returns
 * `changed`, with the current version, if the topic has changed since the form was shown.
 * The slug changes only with the name: the core data import sets its own slugs, so a save
 * that keeps the name keeps the topic's address too, and ignores any slug submitted with it.
 */
export async function updateTopic(
  db: Database,
  id: string,
  submitted: TopicUpdate,
  actor: Actor,
  precondition?: EditPrecondition<TopicRow>,
): Promise<UpdateTopicResult> {
  try {
    return await db.transaction(async (tx) => {
      const [current] = await tx.select().from(topic).where(eq(topic.id, id)).for('update');

      if (current === undefined) return { ok: false, reason: 'not_found' };

      const { title } = submitted;
      const slug = title === current.title ? current.slug : submitted.slug;
      const update = { slug, title };

      if (precondition !== undefined) {
        const version = precondition.versionOf(current);
        if (version !== precondition.version) return { ok: false, reason: 'changed', version };
      }

      if (matches(current, update)) return { ok: true, topic: current, changed: false };

      // Named columns only: the id and creation timestamp stay the database's to set.
      const [updated] = await tx
        .update(topic)
        .set({
          ...update,
          // JS consumers observe millisecond timestamps; a save in the same millisecond
          // still needs a later revision time.
          updatedAt: sql`greatest(now(), ${topic.updatedAt} + interval '1 millisecond')`,
          updatedBy: actor.userId,
        })
        .where(eq(topic.id, id))
        .returning();

      if (updated === undefined) {
        // The row is locked, so a miss means the update matched something other than the row read.
        throw new Error(`updateTopic locked topic ${id} but updated no row`);
      }

      if (updated.slug !== current.slug) await recordSlug(tx, id, updated.slug);

      await recordAudit(tx, actor, [
        { action: 'topic.updated', entityId: id, changes: changesBetween(current, updated) },
      ]);

      return { ok: true, topic: updated, changed: true };
    });
  } catch (error) {
    if (error instanceof SlugTaken || isUniqueViolation(error))
      return { ok: false, reason: 'slug_taken' };
    throw error;
  }
}

/**
 * The database mints the id (UUIDv7) and both timestamps. The add topic form asks only for the
 * name, so a new topic's description is empty.
 */
export async function createTopic(
  db: Database,
  { slug, title }: TopicUpdate,
  actor: Actor,
): Promise<CreateTopicResult> {
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(topic)
        .values({
          description: '',
          slug,
          title,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();

      if (created === undefined) throw new Error('createTopic inserted no row');

      await recordSlug(tx, created.id, created.slug);

      await recordAudit(tx, actor, [
        { action: 'topic.created', entityId: created.id, changes: changesBetween(null, created) },
      ]);

      return { ok: true, topic: created };
    });
  } catch (error) {
    if (error instanceof SlugTaken || isUniqueViolation(error))
      return { ok: false, reason: 'slug_taken' };
    throw error;
  }
}

/** The foreign key from `indicator_version_topic` refuses a linked topic, publications included. */
export async function deleteTopic(
  db: Database,
  id: string,
  actor: Actor,
): Promise<DeleteTopicResult> {
  try {
    return await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: topic.id })
        .from(topic)
        .where(eq(topic.id, id))
        .for('update');
      if (current === undefined) return { ok: false, reason: 'not_found' };
      const subtopics = await tx
        .select({ id: subtopic.id })
        .from(subtopic)
        .where(eq(subtopic.topicId, id));
      const [deleted] = await tx.delete(topic).where(eq(topic.id, id)).returning();

      await recordAudit(tx, actor, [
        {
          action: 'topic.deleted',
          entityId: id,
          changes: {
            ...changesBetween(deleted ?? null, null),
            ...(subtopics.length
              ? listChanges({ subtopicIds: subtopics.map(({ id }) => id) }, { subtopicIds: [] })
              : {}),
          },
        },
      ]);

      return { ok: true };
    });
  } catch (error) {
    if (violatesConstraint(error, 'indicator_version_topic_topic_fk'))
      return { ok: false, reason: 'in_use' };
    throw error;
  }
}
