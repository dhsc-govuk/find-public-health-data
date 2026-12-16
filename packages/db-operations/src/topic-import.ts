import { type Database, schema } from '@fphd/db';
import { inArray, sql } from 'drizzle-orm';

const { SYSTEM_USER_IDS, topic, topicSlug } = schema;

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export interface ExistingTopic {
  id: string;
  slug: string;
  title: string;
  description: string;
}

/** Rows present in the database but absent from the given records — reported, never deleted. */
export function findOrphanedTopics(
  records: schema.TopicRecord[],
  existingTopics: ExistingTopic[],
): ExistingTopic[] {
  const recordIds = new Set(records.map((record) => record.id));

  return existingTopics.filter((topic) => !recordIds.has(topic.id));
}

/**
 * Topics in both the file and the database whose name, slug or description differ: an admin's
 * edit, which the import keeps. Reported so a fix to the file that does not land is seen.
 */
export function findKeptTopics(
  records: schema.TopicRecord[],
  existingTopics: ExistingTopic[],
): ExistingTopic[] {
  const recordsById = new Map(records.map((record) => [record.id, record]));

  return existingTopics.filter((topic) => {
    const record = recordsById.get(topic.id);
    return (
      record !== undefined &&
      (record.slug !== topic.slug ||
        record.title !== topic.title ||
        record.description !== topic.description)
    );
  });
}

export interface UpsertOutcome {
  id: string;
  /** True for a fresh insert (`xmax = 0`), false for a row the conflict clause updated. */
  wasInsert: boolean;
}

export interface UpsertSummary {
  inserted: number;
  updated: number;
  unchanged: number;
}

/**
 * Rows the database didn't return went through the upsert's conflict branch but failed its
 * `setWhere` — i.e. an existing row whose data already matched the incoming record, left
 * untouched.
 */
export function summarizeUpsert(recordCount: number, outcomes: UpsertOutcome[]): UpsertSummary {
  const inserted = outcomes.filter((outcome) => outcome.wasInsert).length;
  const updated = outcomes.filter((outcome) => !outcome.wasInsert).length;

  return { inserted, updated, unchanged: recordCount - inserted - updated };
}

export interface UpsertResult {
  summary: UpsertSummary;
  orphaned: ExistingTopic[];
  /** Topics the file lists that differ in the database, left as they are. */
  kept: ExistingTopic[];
}

/**
 * Inserts the given topics that are not in the database yet, matched on id, as the core data
 * import. A topic already there is left as it is, so an admin's rename survives a re-import.
 * Never deletes: a database row absent from the records is reported back via `orphaned`, not
 * removed.
 */
export async function insertTopics(
  db: Database,
  records: schema.TopicRecord[],
): Promise<UpsertResult> {
  return db.transaction(async (tx) => {
    const existingTopics = await tx
      .select({
        id: topic.id,
        slug: topic.slug,
        title: topic.title,
        description: topic.description,
      })
      .from(topic);

    const orphaned = findOrphanedTopics(records, existingTopics);
    const kept = findKeptTopics(records, existingTopics);

    const inserted = records.length
      ? await tx
          .insert(topic)
          .values(
            records.map((record) => ({
              ...record,
              // A topic in the core data file is live from the import that adds it.
              publishedAt: sql`now()`,
              createdBy: SYSTEM_USER_IDS.coreDataImport,
              updatedBy: SYSTEM_USER_IDS.coreDataImport,
            })),
          )
          .onConflictDoNothing({ target: topic.id })
          .returning({ id: topic.id })
      : [];

    const insertedIds = new Set(inserted.map(({ id }) => id));
    await recordTopicSlugs(
      tx,
      records.filter(({ id }) => insertedIds.has(id)),
    );

    return {
      summary: summarizeUpsert(
        records.length,
        inserted.map(({ id }) => ({ id, wasInsert: true })),
      ),
      orphaned,
      kept,
    };
  });
}

/**
 * Adds each newly imported topic's slug to the slugs it has carried. A slug another topic has
 * carried stops the import, because that topic's old links would otherwise land on this one.
 */
async function recordTopicSlugs(tx: Transaction, records: schema.TopicRecord[]): Promise<void> {
  if (!records.length) return;

  await tx
    .insert(topicSlug)
    .values(records.map(({ id, slug }) => ({ slug, topicId: id })))
    .onConflictDoNothing();

  const owners = await tx
    .select({ slug: topicSlug.slug, topicId: topicSlug.topicId })
    .from(topicSlug)
    .where(
      inArray(
        topicSlug.slug,
        records.map(({ slug }) => slug),
      ),
    );
  const ownerBySlug = new Map(owners.map(({ slug, topicId }) => [slug, topicId]));
  const clashes = records.filter(({ id, slug }) => ownerBySlug.get(slug) !== id);

  if (clashes.length) {
    const named = clashes.map(({ slug }) => slug).join(', ');
    throw new Error(`Topic slugs another topic has carried: ${named}`);
  }
}
