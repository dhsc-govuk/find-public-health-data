import type { ClassificationDimension } from '@fphd/utils/classification-dimension';
import { sql } from 'drizzle-orm';

import type { DatabaseReader } from './client.ts';
import type { ViewSet } from './schema/index.ts';

/** The values of the groups the public API filters indicators by, each group in name order. */
export type GroupRows = {
  /** Each topic followed by its subtopics. A subtopic names its topic; a topic has none. */
  topics: { slug: string; name: string; description: string | null; topicSlug: string | null }[];
  classifications: { dimension: ClassificationDimension; slug: string; name: string }[];
  valueTypes: { name: string }[];
  /** The data sources that published indicators name. */
  sources: { name: string; url: string | null }[];
};

export async function listGroups(db: DatabaseReader, views: ViewSet): Promise<GroupRows> {
  const [topics, classifications, valueTypes, sources] = await Promise.all([
    db.execute<GroupRows['topics'][number]>(sql`
      SELECT slug, name, description, "topicSlug" FROM (
        SELECT t.slug, t.title AS name, t.description, NULL AS "topicSlug",
          t.title AS topic_title, 0 AS level
        FROM published.topic t
        UNION ALL
        SELECT s.slug, s.title, NULL, t.slug, t.title, 1
        FROM published.subtopic s
        JOIN published.topic t ON t.id = s.topic_id
      ) groups
      ORDER BY topic_title, "topicSlug" NULLS FIRST, level, name
    `),
    db.execute<GroupRows['classifications'][number]>(sql`
      SELECT dimension, slug, name FROM published.classification ORDER BY dimension, name
    `),
    db.execute<GroupRows['valueTypes'][number]>(sql`
      SELECT name FROM published.value_type ORDER BY name
    `),
    db.execute<GroupRows['sources'][number]>(sql`
      SELECT DISTINCT ds.name, ds.url
      FROM published.data_source ds
      JOIN ${views.indicator} i ON i.data_source_id = ds.id
      ORDER BY ds.name
    `),
  ]);

  return {
    topics: [...topics],
    classifications: [...classifications],
    valueTypes: [...valueTypes],
    sources: [...sources],
  };
}

/**
 * Changes whenever anything the public API serves changes: an indicator is published or
 * withdrawn, a topic, subtopic or classification is added, edited or deleted, a live-data package
 * is applied, or a deployment imports different core data. Each table's row count goes with its
 * latest time, because deleting a row other than the latest leaves that time as it was. A package
 * sets publication times from the source, so a change to its observations can leave the latest
 * publication time as it was too.
 */
export async function getDataVersion(db: DatabaseReader, views: ViewSet): Promise<string> {
  const [row] = await db.execute<{ version: string | null }>(sql`
    SELECT concat_ws('|',
      (SELECT concat(count(*), ':', max(last_published_at)) FROM ${views.indicator}),
      (SELECT concat(count(*), ':', max(updated_at)) FROM published.topic),
      (SELECT concat(count(*), ':', max(updated_at)) FROM published.subtopic),
      (SELECT concat(count(*), ':', max(updated_at)) FROM published.classification),
      (SELECT digest FROM published.core_data_version),
      (SELECT applied_at FROM published.data_migration_version)
    ) AS version
  `);

  return row?.version ?? '';
}
