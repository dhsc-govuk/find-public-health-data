import { type Database, schema } from '@fphd/db';
import { type Actor, recordAudit } from '@fphd/db/audit-log';
import { eq, sql } from 'drizzle-orm';

import type { EditPrecondition } from './edit-version.ts';
import type { Transaction } from './indicator-repository-sql.ts';
import type { TopicContentField } from './topic-content-contract.ts';

const { topic, topicContent } = schema;

/** The columns of `topic_content`, one for each field but the overview summary. */
type ContentColumn = 'officialStatistics' | 'reports' | 'regionalAndLocal' | 'otherInformation';

/**
 * Where each field is stored, and the name its audit entry gives it. The overview summary is the
 * topic's own description, and the other fields are columns of its `topic_content` row.
 */
const STORAGE: Readonly<
  Record<TopicContentField, { column: ContentColumn | 'description'; audited: string }>
> = {
  'overview-summary': { column: 'description', audited: 'overviewSummary' },
  'official-statistics': { column: 'officialStatistics', audited: 'officialStatistics' },
  reports: { column: 'reports', audited: 'reports' },
  'regional-and-local': { column: 'regionalAndLocal', audited: 'regionalAndLocal' },
  'other-information': { column: 'otherInformation', audited: 'otherInformation' },
};

/** The topic's page content, every field an empty string when it has none. */
export type TopicContentRow = Record<TopicContentField, string>;

export type UpdateTopicContentResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'changed'; version: string };

/**
 * A field's text as the database holds it, for the audit log: an empty overview summary is an
 * empty description, and an empty field of `topic_content` is null.
 */
function stored(column: ContentColumn | 'description', text: string): string | null {
  return column === 'description' || text !== '' ? text : null;
}

/** The fields a topic's `topic_content` row holds, each null when it has none. */
async function readContentRow(
  tx: Transaction,
  topicId: string,
): Promise<Record<ContentColumn, string | null> | undefined> {
  const [row] = await tx
    .select({
      officialStatistics: topicContent.officialStatistics,
      reports: topicContent.reports,
      regionalAndLocal: topicContent.regionalAndLocal,
      otherInformation: topicContent.otherInformation,
    })
    .from(topicContent)
    .where(eq(topicContent.topicId, topicId));
  return row;
}

/**
 * Every field of the topic's page content, from its description and its `topic_content` row.
 * A topic without a row has no content in those fields. Undefined when there is no such topic.
 */
export async function getTopicContent(
  db: Database,
  topicId: string,
): Promise<TopicContentRow | undefined> {
  const [row] = await db
    .select({
      description: topic.description,
      officialStatistics: topicContent.officialStatistics,
      reports: topicContent.reports,
      regionalAndLocal: topicContent.regionalAndLocal,
      otherInformation: topicContent.otherInformation,
    })
    .from(topic)
    .leftJoin(topicContent, eq(topicContent.topicId, topic.id))
    .where(eq(topic.id, topicId));

  if (row === undefined) return undefined;

  return {
    'overview-summary': row.description,
    'official-statistics': row.officialStatistics ?? '',
    reports: row.reports ?? '',
    'regional-and-local': row.regionalAndLocal ?? '',
    'other-information': row.otherInformation ?? '',
  };
}

/**
 * Saves one field of the topic's page content, unless that field has changed since the form was
 * shown. Changes to the topic's other fields, its name or its indicators do not count. Empty text
 * clears the field: the description becomes empty, and a `topic_content` column becomes null,
 * with the row kept so that the core data import, which only inserts, does not restore it.
 *
 * The lock on the topic row comes first, as in every write to a topic, so two saves cannot both
 * read the old text. The save marks the topic as changed by the actor, for the dashboard's Last
 * edited.
 */
export async function updateTopicContent(
  db: Database,
  topicId: string,
  field: TopicContentField,
  text: string,
  actor: Actor,
  precondition: EditPrecondition<string>,
): Promise<UpdateTopicContentResult> {
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ description: topic.description })
      .from(topic)
      .where(eq(topic.id, topicId))
      .for('no key update');

    if (locked === undefined) return { ok: false, reason: 'not_found' };

    const { column, audited } = STORAGE[field];
    const current =
      column === 'description'
        ? locked.description
        : ((await readContentRow(tx, topicId))?.[column] ?? '');

    const version = precondition.versionOf(current);
    if (version !== precondition.version) return { ok: false, reason: 'changed', version };

    if (current === text) return { ok: true, changed: false };

    if (column !== 'description') {
      const stored = text === '' ? null : text;
      await tx
        .insert(topicContent)
        .values({ topicId, [column]: stored })
        .onConflictDoUpdate({ target: topicContent.topicId, set: { [column]: stored } });
    }

    await tx
      .update(topic)
      .set({
        ...(column === 'description' ? { description: text } : {}),
        // JS consumers observe millisecond timestamps; a save in the same millisecond still
        // needs a later revision time.
        updatedAt: sql`greatest(now(), ${topic.updatedAt} + interval '1 millisecond')`,
        updatedBy: actor.userId,
      })
      .where(eq(topic.id, topicId));

    await recordAudit(tx, actor, [
      {
        action: 'topic.page_content_changed',
        entityId: topicId,
        changes: { [audited]: { before: stored(column, current), after: stored(column, text) } },
      },
    ]);

    return { ok: true, changed: true };
  });
}
