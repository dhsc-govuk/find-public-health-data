import { z } from '@fphd/config';
import { type Database, schema } from '@fphd/db';

import { findDuplicates } from './parse-topics-file.ts';
import { summarizeUpsert, type UpsertSummary } from './topic-import.ts';

const { topicContent, topicContentRecordSchema } = schema;

export function parseTopicContentFile(data: unknown): schema.TopicContentRecord[] {
  const result = z.array(topicContentRecordSchema).safeParse(data);
  if (!result.success) {
    throw new Error(`Invalid topic content file:\n${z.prettifyError(result.error)}`);
  }
  const duplicates = findDuplicates(result.data.map(({ topicId }) => topicId));
  if (duplicates.length) throw new Error(`Duplicate topic content: ${duplicates.join(', ')}`);
  return result.data;
}

/**
 * Inserts the page content of each topic that has none in the database yet. A topic that already
 * has a content row is left as it is, so an admin's edit survives a re-import, and so does a field
 * they cleared. Never deletes.
 */
export async function insertTopicContent(
  db: Database,
  records: schema.TopicContentRecord[],
): Promise<UpsertSummary> {
  const inserted =
    records.length === 0
      ? []
      : await db
          .insert(topicContent)
          .values(records)
          .onConflictDoNothing()
          .returning({ topicId: topicContent.topicId });

  return summarizeUpsert(
    records.length,
    inserted.map(({ topicId }) => ({ id: topicId, wasInsert: true })),
  );
}
