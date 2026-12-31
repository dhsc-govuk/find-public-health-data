import { readFile } from 'node:fs/promises';

import { createDbFromTransaction } from '@fphd/db';
import type postgres from 'postgres';

import { MIGRATION_USER_ID } from './data-migration-actors.ts';
import type { DataMigrationProgressReporter } from './data-migration-copy.ts';
import type { DataMigrationManifest } from './data-migration-manifest.ts';
import {
  type DataMigrationRelationships,
  parseDataMigrationRelationships,
} from './data-migration-relationships.ts';
import { applyIndicatorTopics } from './indicator-topic-import.ts';

export async function readMigrationRelationships(
  directory: string,
  manifest: DataMigrationManifest,
): Promise<DataMigrationRelationships> {
  const relationships = parseDataMigrationRelationships(
    JSON.parse(await readFile(`${directory}/${manifest.relationships.file}`, 'utf8')),
  );
  if (relationships.indicators.length !== manifest.relationships.rows) {
    throw new Error('Reviewed relationship coverage count does not match the manifest');
  }
  return relationships;
}

function withoutIndicators(
  relationships: DataMigrationRelationships,
  excluded: ReadonlySet<number>,
): DataMigrationRelationships {
  const kept = ({ fingertipsId }: { fingertipsId: number }) => !excluded.has(fingertipsId);
  return {
    ...relationships,
    indicators: relationships.indicators.filter((id) => !excluded.has(id)),
    indicatorTopics: relationships.indicatorTopics.filter(kept),
    indicatorSubtopics: relationships.indicatorSubtopics.filter(kept),
    indicatorClassifications: relationships.indicatorClassifications.filter(kept),
    areaContextIndicators: relationships.areaContextIndicators.filter((id) => !excluded.has(id)),
    indicatorDataUpdatedAt: Object.fromEntries(
      Object.entries(relationships.indicatorDataUpdatedAt).filter(
        ([id]) => !excluded.has(Number(id)),
      ),
    ),
  };
}

/**
 * Puts the topics an indicator has now in place of the package's, where an admin has tagged or
 * untagged it from a topic's page. Such a change goes straight onto the version the migration wrote
 * and leaves its author as it was, so the audit log is the only record that a publisher made it.
 * The rest of the indicator still follows the source. Call it once publishers are locked out, and
 * before any row is written.
 */
export async function keepAdminTopics(
  tx: postgres.TransactionSql,
  relationships: DataMigrationRelationships,
): Promise<DataMigrationRelationships> {
  const rows = await tx<{ shortId: number; topicId: string | null; subtopicId: string | null }[]>`
    SELECT migrated.short_id AS "shortId", t.topic_id AS "topicId", s.subtopic_id AS "subtopicId"
    FROM (
      SELECT DISTINCT ON (i.id) i.short_id, v.id AS version_id
      FROM indicator i
      JOIN indicator_version v ON v.indicator_id = i.id AND v.status = 'published'
        AND v.created_by = ${MIGRATION_USER_ID} AND v.updated_by = ${MIGRATION_USER_ID}
      WHERE EXISTS (
        SELECT 1 FROM audit_log a
        WHERE a.entity_type = 'indicator' AND a.entity_id = i.id::text
          AND a.action IN ('indicator.tagged_from_topic', 'indicator.untagged_from_topic')
      )
      ORDER BY i.id, v.published_at DESC, v.id DESC
    ) migrated
    LEFT JOIN indicator_version_topic t ON t.indicator_version_id = migrated.version_id
    LEFT JOIN indicator_version_subtopic s
      ON s.indicator_version_id = t.indicator_version_id AND s.topic_id = t.topic_id
    WHERE migrated.short_id = ANY (${tx.array([...relationships.indicators])}::integer[])
  `;
  if (rows.length === 0) return relationships;
  const retagged = new Set(rows.map(({ shortId }) => shortId));
  const fromPackage = ({ fingertipsId }: { fingertipsId: number }) => !retagged.has(fingertipsId);
  const topics = new Map(
    rows.flatMap(({ shortId, topicId }) =>
      topicId ? [[`${shortId}:${topicId}`, { fingertipsId: shortId, topicId }] as const] : [],
    ),
  );
  return {
    ...relationships,
    indicatorTopics: [...relationships.indicatorTopics.filter(fromPackage), ...topics.values()],
    indicatorSubtopics: [
      ...relationships.indicatorSubtopics.filter(fromPackage),
      ...rows.flatMap(({ shortId, topicId, subtopicId }) =>
        topicId && subtopicId ? [{ fingertipsId: shortId, topicId, subtopicId }] : [],
      ),
    ],
  };
}

/**
 * Records the held indicators whose topics, tags or update date the package changes, as these are
 * in no table's rows for withholdPublisherRows to record. They are compared with the version the
 * migration last wrote: a publisher's own version says nothing about what the source changed.
 */
export async function holdChangedRelationships(
  tx: postgres.TransactionSql,
  relationships: DataMigrationRelationships,
  heldIndicators: readonly number[],
  migrationId: string,
): Promise<void> {
  const covered = new Set(relationships.indicators);
  const held = heldIndicators.filter((id) => covered.has(id));
  if (held.length === 0) return;
  const links = [
    ...relationships.indicatorTopics.map((row) => [row.fingertipsId, 'topic', row.topicId]),
    ...relationships.indicatorSubtopics.map((row) => [
      row.fingertipsId,
      'subtopic',
      row.subtopicId,
    ]),
    ...relationships.indicatorClassifications.map((row) => [
      row.fingertipsId,
      'classification',
      row.classificationId,
    ]),
  ].map(([shortId, kind, id]) => ({ short_id: shortId, kind, id }));
  const dates = Object.entries(relationships.indicatorDataUpdatedAt).flatMap(([id, updatedAt]) =>
    updatedAt
      ? [
          {
            short_id: Number(id),
            updated_at: updatedAt.endsWith('Z') ? updatedAt : `${updatedAt}Z`,
          },
        ]
      : [],
  );
  await tx`
    WITH migrated AS (
      SELECT DISTINCT ON (i.id) i.id AS indicator_id, i.short_id, i.data_updated_at,
        v.id AS version_id, current.id IS NOT NULL AS is_current
      FROM indicator i
      JOIN indicator_version v ON v.indicator_id = i.id AND v.status = 'published'
        AND v.created_by = ${MIGRATION_USER_ID} AND v.updated_by = ${MIGRATION_USER_ID}
      LEFT JOIN current_published_version current ON current.id = v.id
      WHERE i.short_id = ANY (${tx.array([...held])}::integer[])
      ORDER BY i.id, v.published_at DESC, v.id DESC
    ), live AS (
      SELECT m.indicator_id, 'topic' AS kind, t.topic_id AS id
      FROM migrated m JOIN indicator_version_topic t ON t.indicator_version_id = m.version_id
      UNION ALL
      SELECT m.indicator_id, 'subtopic', s.subtopic_id
      FROM migrated m JOIN indicator_version_subtopic s ON s.indicator_version_id = m.version_id
      UNION ALL
      SELECT m.indicator_id, 'classification', c.classification_id
      FROM migrated m
      JOIN indicator_version_classification c ON c.indicator_version_id = m.version_id
    ), packaged AS (
      SELECT m.indicator_id, link.kind, link.id
      FROM jsonb_to_recordset(${tx.json(links)}) AS link (short_id integer, kind text, id uuid)
      JOIN migrated m ON m.short_id = link.short_id
    ), changed AS (
      (SELECT * FROM live EXCEPT SELECT * FROM packaged)
      UNION ALL
      (SELECT * FROM packaged EXCEPT SELECT * FROM live)
    )
    INSERT INTO data_migration_held_indicator (indicator_id, since_migration_id)
    SELECT indicator_id, ${migrationId} FROM changed
    UNION
    SELECT m.indicator_id, ${migrationId}
    FROM jsonb_to_recordset(${tx.json(dates)}) AS date (short_id integer, updated_at timestamptz)
    JOIN migrated m ON m.short_id = date.short_id
    -- Publishing sets this date too, so it is the migration's only while its version is current.
    WHERE m.is_current AND m.data_updated_at IS DISTINCT FROM date.updated_at
    ON CONFLICT DO NOTHING
  `;
}

export async function applyRelationships(
  tx: postgres.TransactionSql,
  kind: DataMigrationManifest['kind'],
  packageRelationships: DataMigrationRelationships,
  heldIndicators: readonly number[],
  report: DataMigrationProgressReporter,
): Promise<void> {
  report({ table: 'indicator_relationships', phase: 'relationships', state: 'started' });
  const relationships = withoutIndicators(packageRelationships, new Set(heldIndicators));
  const published = await tx<{ shortId: number; versionId: string }[]>`
    SELECT i.short_id AS "shortId", current.id AS "versionId"
    FROM indicator i JOIN current_published_version current ON current.indicator_id = i.id
    JOIN indicator_version v ON v.id = current.id
    WHERE v.created_by = ${MIGRATION_USER_ID} AND v.updated_by = ${MIGRATION_USER_ID}
      AND i.short_id <> ALL (${tx.array([...heldIndicators])}::integer[])
    ORDER BY i.short_id
  `;
  const sourceIndicators =
    kind === 'baseline'
      ? await tx<{ shortId: number }[]>`SELECT short_id AS "shortId" FROM indicator`
      : await tx<{ shortId: number }[]>`
        SELECT short_id AS "shortId" FROM data_migration_upsert_indicator
        UNION
        SELECT i.short_id AS "shortId" FROM indicator i
        JOIN migration_source_indicator_version v ON v.indicator_id = i.id
      `;
  const reviewedIds = new Set(relationships.indicators);
  const unreviewed = sourceIndicators
    .filter(({ shortId }) => !reviewedIds.has(shortId))
    .map(({ shortId }) => shortId);
  if (unreviewed.length > 0) {
    throw new Error(
      `Migrated source indicators are missing from reviewed relationship coverage: ${unreviewed.join(', ')}`,
    );
  }
  const actual = published.map(({ shortId }) => shortId);
  const declared = [...relationships.indicators].sort((left, right) => left - right);
  if (actual.length !== declared.length || actual.some((id, index) => id !== declared[index])) {
    const publishedIds = new Set(actual);
    const missing = actual.filter((id) => !reviewedIds.has(id));
    const unavailable = declared.filter((id) => !publishedIds.has(id));
    const problems = [
      missing.length > 0 ? `published indicators absent from coverage: ${missing.join(', ')}` : '',
      unavailable.length > 0
        ? `declared indicators without a published version: ${unavailable.join(', ')}`
        : '',
    ].filter(Boolean);
    throw new Error(
      `Reviewed relationship coverage does not match the migrated indicators (${problems.join('; ')})`,
    );
  }
  if (published.length > 0) {
    const versionIds = published.map(({ versionId }) => versionId);
    await tx`DELETE FROM indicator_version_topic WHERE indicator_version_id IN ${tx(versionIds)}`;
    await tx`DELETE FROM indicator_version_classification WHERE indicator_version_id IN ${tx(versionIds)}`;
    await tx`
      UPDATE indicator_version
      SET has_framework = false, has_life_stage = false, has_risk_factor = false,
        has_official_statistics = false, official_statistics_designation = NULL
      WHERE id IN ${tx(versionIds)}
    `;
  }
  const summary = await applyIndicatorTopics(createDbFromTransaction(tx), relationships);
  if (
    summary.unknownIndicators.length > 0 ||
    summary.unknownTopics.length > 0 ||
    summary.unknownClassifications.length > 0 ||
    summary.unknownSubtopics.length > 0 ||
    summary.subtopicLinks !== relationships.indicatorSubtopics.length ||
    summary.links !== relationships.indicatorTopics.length ||
    summary.classificationLinks !== relationships.indicatorClassifications.length
  ) {
    const problems = [
      summary.unknownIndicators.length > 0
        ? `unknown indicators: ${summary.unknownIndicators.join(', ')}`
        : '',
      summary.unknownTopics.length > 0 ? `unknown topics: ${summary.unknownTopics.join(', ')}` : '',
      summary.unknownClassifications.length > 0
        ? `unknown classifications: ${summary.unknownClassifications.join(', ')}`
        : '',
      summary.unknownSubtopics.length > 0
        ? `unknown subtopics: ${summary.unknownSubtopics.join(', ')}`
        : '',
      summary.subtopicLinks !== relationships.indicatorSubtopics.length
        ? `subtopic links: ${summary.subtopicLinks}/${relationships.indicatorSubtopics.length}`
        : '',
      summary.links !== relationships.indicatorTopics.length
        ? `topic links: ${summary.links}/${relationships.indicatorTopics.length}`
        : '',
      summary.classificationLinks !== relationships.indicatorClassifications.length
        ? `classification links: ${summary.classificationLinks}/${relationships.indicatorClassifications.length}`
        : '',
    ].filter(Boolean);
    throw new Error(
      `Reviewed indicator relationships did not apply completely (${problems.join('; ')})`,
    );
  }
  const withoutTopics = await tx<{ shortId: number; name: string | null }[]>`
    SELECT i.short_id AS "shortId", v.name
    FROM indicator i
    JOIN current_published_version current ON current.indicator_id = i.id
    JOIN indicator_version v ON v.id = current.id
    WHERE v.created_by = ${MIGRATION_USER_ID} AND v.updated_by = ${MIGRATION_USER_ID}
      AND i.short_id <> ALL (${tx.array([...relationships.areaContextIndicators, ...heldIndicators])}::integer[])
      AND NOT EXISTS (
      SELECT 1 FROM indicator_version_topic t
      WHERE t.indicator_version_id = current.id
    )
    ORDER BY i.short_id
  `;
  if (withoutTopics.length > 0) {
    throw new Error(
      `Migrated indicators have no topic: ${withoutTopics
        .map(({ shortId, name }) => (name ? `${shortId} (${name})` : String(shortId)))
        .join(', ')}`,
    );
  }
  report({ table: 'indicator_relationships', phase: 'relationships', state: 'complete' });
}
