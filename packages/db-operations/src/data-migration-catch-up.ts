import type postgres from 'postgres';

import { copyInto, type DataMigrationProgressReporter } from './data-migration-copy.ts';
import { applyDeletes, prepareVersionDeletes } from './data-migration-deletes.ts';
import { validateMigrationHeader } from './data-migration-header.ts';
import type { BaselineManifest } from './data-migration-manifest.ts';
import { stageReadyIndicators } from './data-migration-publisher-work.ts';
import {
  applyRelationships,
  keepAdminTopics,
  readMigrationRelationships,
} from './data-migration-relationship-import.ts';
import { applyLegacySources } from './data-migration-sources.ts';
import {
  applyIndicatorVersionRows,
  applyUpserts,
  applyVersionBatchPointers,
  countStaged,
  upsertStage,
} from './data-migration-table-import.ts';
import { applyFingertipsGoals } from './fingertips-goals.ts';
import { readLegacySourceMap } from './legacy-sources.ts';
import { stageReferenceMaps } from './reference-data-maps.ts';

export interface CatchUpResult {
  /** Short ids of the indicators brought back in line. */
  caughtUp: number[];
  changes: Record<string, { upserts: number; deletes: number }>;
}

function isOneOf(column: string, ids: readonly string[]): string {
  return `"${column}" = ANY ('{${ids.join(',')}}'::uuid[])`;
}

/**
 * Rebuilds the held indicators no publisher is working on any more from the full snapshot the
 * latest increment was built from, so they match Fingertips again and take the next increment.
 *
 * An increment holds only changes, and these indicators missed some. Their rows are replaced
 * rather than compared, as nothing records which changes they missed.
 */
export async function catchUpHeldIndicators(
  tx: postgres.TransactionSql,
  directory: string,
  manifest: BaselineManifest,
  report: DataMigrationProgressReporter,
): Promise<CatchUpResult> {
  const ready = await stageReadyIndicators(tx);
  if (ready.length === 0) return { caughtUp: [], changes: {} };
  const caughtUp = ready.map(({ shortId }) => shortId);
  const ids = ready.map(({ id }) => id);

  const relationships = await keepAdminTopics(
    tx,
    await readMigrationRelationships(directory, manifest),
  );
  await stageReferenceMaps(tx, directory, manifest, report);
  await tx`
    CREATE TEMP TABLE migration_former_data_source ON COMMIT DROP AS
    SELECT DISTINCT v.data_source_id AS id FROM indicator_version v
    JOIN migration_ready_indicator r ON r.id = v.indicator_id
    WHERE v.data_source_id IS NOT NULL
  `;

  const changes: CatchUpResult['changes'] = {};
  // The observations' notes and dimensions would go with them, but uncounted.
  for (const table of ['observation_note', 'observation_dimension']) {
    const { count } = await tx.unsafe(`
      DELETE FROM "${table}" WHERE observation_id IN (
        SELECT o.id FROM observation o JOIN migration_ready_indicator r ON r.id = o.indicator_id
      )
    `);
    changes[table] = { upserts: 0, deletes: count };
  }
  for (const table of ['observation', 'indicator_grouping']) {
    const { count } = await tx.unsafe(
      `DELETE FROM "${table}" WHERE indicator_id IN (SELECT id FROM migration_ready_indicator)`,
    );
    changes[table] = { upserts: 0, deletes: count };
  }

  async function upsert(table: string, only: string): Promise<void> {
    const file = `${directory}/${table}.csv.gz`;
    const upserts = await applyUpserts(tx, table, file, { only }, report);
    changes[table] = { upserts, deletes: changes[table]?.deletes ?? 0 };
  }

  await upsert('indicator', isOneOf('id', ids));
  const ofReady = isOneOf('indicator_id', ids);
  const { hasBatchPointers, applied } = await applyIndicatorVersionRows(
    tx,
    directory,
    'upsert',
    { only: ofReady },
    report,
  );
  changes.indicator_version = { upserts: applied, deletes: 0 };
  await applyLegacySources(tx, directory, readLegacySourceMap());
  await applyFingertipsGoals(tx, 'migration_source_indicator_version');
  for (const table of ['upload_batch', 'indicator_grouping', 'observation']) {
    await upsert(table, ofReady);
  }
  // A bridge row names its observation alone. COPY tests each row against every id of a list, which
  // is too slow for as many observations as an indicator can have, so this looks each one up.
  await tx.unsafe(`ALTER TABLE "${upsertStage('observation')}" ADD PRIMARY KEY (id)`);
  await tx.unsafe(`ANALYZE "${upsertStage('observation')}"`);
  await tx.unsafe(`
    CREATE OR REPLACE FUNCTION pg_temp.is_staged_observation(uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE AS $$ BEGIN
      RETURN EXISTS (SELECT 1 FROM "${upsertStage('observation')}" WHERE id = $1);
    END $$
  `);
  for (const table of ['observation_dimension', 'observation_note']) {
    await upsert(table, 'pg_temp.is_staged_observation(observation_id)');
  }
  if (hasBatchPointers) await applyVersionBatchPointers(tx);

  for (const [table, owner, staged] of [
    ['indicator', 'id', upsertStage('indicator')],
    ['indicator_version', 'indicator_id', 'migration_source_indicator_version'],
    ['upload_batch', 'indicator_id', upsertStage('upload_batch')],
  ]) {
    await tx.unsafe(`
      CREATE TEMP TABLE "data_migration_delete_${table}" ON COMMIT DROP AS
      SELECT t.id FROM "${table}" t
      WHERE t."${owner}" IN (SELECT id FROM migration_ready_indicator)
        AND NOT EXISTS (SELECT 1 FROM "${staged}" s WHERE s.id = t.id)
    `);
  }
  await prepareVersionDeletes(tx);
  for (const table of ['upload_batch', 'indicator_version', 'indicator']) {
    const deletes = await applyDeletes(tx, table);
    changes[table] = { upserts: changes[table]?.upserts ?? 0, deletes };
  }
  // An increment leaves a dropped source in place while a held indicator names it, and no later one
  // drops it again.
  const sourceFile = `${directory}/data_source.csv.gz`;
  const { rawHeader } = await validateMigrationHeader(tx, 'data_source', sourceFile);
  await tx`CREATE TEMP TABLE migration_current_data_source (LIKE data_source INCLUDING DEFAULTS) ON COMMIT DROP`;
  await copyInto(
    tx,
    'migration_current_data_source',
    rawHeader,
    sourceFile,
    'staging data_source',
    { table: 'data_source', phase: 'delete' },
    report,
  );
  await countStaged(
    tx,
    'migration_current_data_source',
    { expected: manifest.tables.data_source?.rows },
    (count, expected) => `data_source staged ${count} rows; package declares ${expected}`,
  );
  await tx`
    CREATE TEMP TABLE data_migration_delete_data_source ON COMMIT DROP AS
    SELECT former.id FROM migration_former_data_source former
    WHERE NOT EXISTS (SELECT 1 FROM migration_current_data_source s WHERE s.id = former.id)
      AND NOT EXISTS (SELECT 1 FROM indicator_version v WHERE v.data_source_id = former.id)
  `;
  changes.data_source = { upserts: 0, deletes: await applyDeletes(tx, 'data_source') };

  const others = await tx<{ shortId: number }[]>`
    SELECT short_id AS "shortId" FROM indicator
    WHERE id NOT IN (SELECT id FROM migration_ready_indicator)
  `;
  await applyRelationships(
    tx,
    'incremental',
    relationships,
    others.map(({ shortId }) => shortId),
    report,
  );

  await tx`
    DELETE FROM data_migration_held_row
    WHERE indicator_id IN (SELECT id FROM migration_ready_indicator)
  `;
  await tx`
    DELETE FROM data_migration_held_indicator
    WHERE indicator_id IN (SELECT id FROM migration_ready_indicator)
  `;
  return { caughtUp, changes };
}
