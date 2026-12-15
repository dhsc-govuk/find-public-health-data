import { z } from '@fphd/config';
import { type Database, schema } from '@fphd/db';
import { asc } from 'drizzle-orm';

import { findDuplicates } from './parse-topics-file.ts';
import { summarizeUpsert, type UpsertSummary } from './topic-import.ts';

const { subtopic, subtopicRecordSchema } = schema;

export interface SubtopicUpsertResult {
  summary: UpsertSummary;
  orphaned: Pick<schema.SubtopicRecord, 'id' | 'topicId' | 'slug' | 'title'>[];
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
 * is left as it is, so an admin's rename survives a re-import. A new record whose name its topic
 * already has, from a sub-topic an admin added, is skipped, and the admin's sub-topic is reported
 * in `orphaned`. Never deletes: a database row absent
 * from the records is reported back via `orphaned`, not removed.
 */
export async function insertSubtopics(
  db: Database,
  records: schema.SubtopicRecord[],
): Promise<SubtopicUpsertResult> {
  return db.transaction(async (tx) => {
    const inserted =
      records.length === 0
        ? []
        : await tx
            .insert(subtopic)
            .values(records)
            .onConflictDoNothing()
            .returning({ id: subtopic.id });
    const ids = new Set(records.map(({ id }) => id));
    const existing = await tx
      .select({
        id: subtopic.id,
        topicId: subtopic.topicId,
        slug: subtopic.slug,
        title: subtopic.title,
      })
      .from(subtopic)
      .orderBy(asc(subtopic.title));
    return {
      summary: summarizeUpsert(
        records.length,
        inserted.map(({ id }) => ({ id, wasInsert: true })),
      ),
      orphaned: existing.filter(({ id }) => !ids.has(id)),
    };
  });
}
