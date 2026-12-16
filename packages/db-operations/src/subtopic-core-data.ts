import { z } from '@fphd/config';
import { type Database, schema } from '@fphd/db';
import { asc } from 'drizzle-orm';

import { findDuplicates } from './parse-topics-file.ts';
import { summarizeUpsert, type UpsertSummary } from './topic-import.ts';

const { subtopic, subtopicRecordSchema } = schema;

type ExistingSubtopic = Pick<schema.SubtopicRecord, 'id' | 'topicId' | 'slug' | 'title'>;

export interface SubtopicUpsertResult {
  /** Inserted and unchanged sub-topics. A skipped one counts as neither. */
  summary: UpsertSummary;
  /** Sub-topics in the database that the file does not list, left in place. */
  orphaned: ExistingSubtopic[];
  /** Sub-topics the file lists whose name differs in the database, as an admin left it. */
  kept: ExistingSubtopic[];
  /** Sub-topics from the file not added, because their topic already has one of that name. */
  skipped: ExistingSubtopic[];
}

export function parseSubtopicsFile(data: unknown): schema.SubtopicRecord[] {
  const result = z.array(subtopicRecordSchema).safeParse(data);
  if (!result.success) throw new Error(`Invalid subtopics file:\n${z.prettifyError(result.error)}`);
  const duplicates = [
    ...findDuplicates(result.data.map(({ id }) => id)),
    ...findDuplicates(result.data.map(({ topicId, slug }) => `${topicId}:${slug}`)),
  ];
  if (duplicates.length) throw new Error(`Duplicate subtopics: ${duplicates.join(', ')}`);
  return result.data;
}

/**
 * Inserts the sub-topics the database does not hold yet, matched on id. A sub-topic already there
 * is left as it is, so an admin's rename survives a re-import, and is reported in `kept` when it
 * differs from the file. A new record whose name its topic already has, from a sub-topic an admin
 * added, is reported in `skipped`, and the admin's sub-topic in `orphaned`. Never deletes: a
 * database row absent from the records is reported in `orphaned`, not removed.
 */
export async function insertSubtopics(
  db: Database,
  records: schema.SubtopicRecord[],
): Promise<SubtopicUpsertResult> {
  return db.transaction(async (tx) => {
    const readExisting = () =>
      tx
        .select({
          id: subtopic.id,
          topicId: subtopic.topicId,
          slug: subtopic.slug,
          title: subtopic.title,
        })
        .from(subtopic)
        .orderBy(asc(subtopic.title));

    const before = new Map((await readExisting()).map((row) => [row.id, row]));
    const inserted =
      records.length === 0
        ? []
        : await tx
            .insert(subtopic)
            .values(records)
            .onConflictDoNothing()
            .returning({ id: subtopic.id });
    const insertedIds = new Set(inserted.map(({ id }) => id));
    const ids = new Set(records.map(({ id }) => id));

    const kept = records.flatMap(({ id, slug, title }) => {
      const row = before.get(id);
      return row !== undefined && (row.slug !== slug || row.title !== title) ? [row] : [];
    });
    const skipped = records
      .filter(({ id }) => !before.has(id) && !insertedIds.has(id))
      .map(({ id, topicId, slug, title }) => ({ id, topicId, slug, title }));

    return {
      summary: summarizeUpsert(
        records.length - skipped.length,
        inserted.map(({ id }) => ({ id, wasInsert: true })),
      ),
      orphaned: (await readExisting()).filter(({ id }) => !ids.has(id)),
      kept,
      skipped,
    };
  });
}
