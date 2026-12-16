import { type Database, schema } from '@fphd/db';
import { type Actor, type AuditAction, changesBetween, recordAudit } from '@fphd/db/audit-log';
import { asc, eq, getTableColumns, sql } from 'drizzle-orm';

import type { EditPrecondition } from './edit-version.ts';

const { appUser, topic, topicSlug } = schema;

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

export type TopicStatus = 'draft' | 'live' | 'retired';

/** A draft until published, then live until retired. Only a live topic is on the public site. */
export function topicStatus({ publishedAt, retiredAt }: TopicRow): TopicStatus {
  if (publishedAt === null) return 'draft';
  return retiredAt === null ? 'live' : 'retired';
}

/** The moves between statuses. No topic goes back to being a draft. */
export type TopicStatusChange = 'publish' | 'retire' | 'unretire';

export type ChangeTopicStatusResult =
  | { ok: true; topic: TopicRow; changed: boolean }
  | { ok: false; reason: 'not_found' | 'not_allowed' };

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
 * name, so a new topic's description is empty. A new topic is a draft until it is published.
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

/**
 * The status each move starts from and ends in, and what it sets. Publishing a draft and
 * unretiring a retired topic both make it live; only a live topic can be retired.
 */
const STATUS_MOVES = {
  publish: {
    from: 'draft',
    to: 'live',
    action: 'topic.published',
    set: { publishedAt: sql`now()` },
  },
  unretire: { from: 'retired', to: 'live', action: 'topic.unretired', set: { retiredAt: null } },
  retire: { from: 'live', to: 'retired', action: 'topic.retired', set: { retiredAt: sql`now()` } },
} as const satisfies Record<
  TopicStatusChange,
  {
    from: TopicStatus;
    to: TopicStatus;
    action: AuditAction;
    set: Partial<Record<'publishedAt' | 'retiredAt', unknown>>;
  }
>;

/**
 * Makes the move. A topic already where the move ends is left as it is, so a second submit
 * changes nothing. A topic anywhere else but where the move starts is refused, so a page shown
 * before someone else moved the topic cannot make a different move, such as a stale Publish
 * unretiring a topic retired since. The row lock keeps two moves at once from both reading the
 * old status.
 */
export async function changeTopicStatus(
  db: Database,
  id: string,
  change: TopicStatusChange,
  actor: Actor,
): Promise<ChangeTopicStatusResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(topic).where(eq(topic.id, id)).for('update');

    if (current === undefined) return { ok: false, reason: 'not_found' };

    const status = topicStatus(current);
    const move = STATUS_MOVES[change];

    if (status === move.to) return { ok: true, topic: current, changed: false };
    if (status !== move.from) return { ok: false, reason: 'not_allowed' };

    const [updated] = await tx
      .update(topic)
      .set({
        ...move.set,
        updatedAt: sql`greatest(now(), ${topic.updatedAt} + interval '1 millisecond')`,
        updatedBy: actor.userId,
      })
      .where(eq(topic.id, id))
      .returning();

    if (updated === undefined) {
      throw new Error(`changeTopicStatus locked topic ${id} but updated no row`);
    }

    await recordAudit(tx, actor, [
      { action: move.action, entityId: id, changes: changesBetween(current, updated) },
    ]);

    return { ok: true, topic: updated, changed: true };
  });
}
