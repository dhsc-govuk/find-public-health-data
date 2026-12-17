import type postgres from 'postgres';

import { applyBaselineHighlights } from './baseline-highlights.ts';
import { catchUpHeldIndicators } from './data-migration-catch-up.ts';
import type { DataMigrationProgressReporter } from './data-migration-copy.ts';
import {
  applyDeletes,
  DELETED_FIRST_TABLES,
  prepareVersionDeletes,
  stageDeletes,
} from './data-migration-deletes.ts';
import type { DataMigrationManifest } from './data-migration-manifest.ts';
import {
  DATA_MIGRATION_REFERENCE_TABLES,
  DATA_MIGRATION_TABLES,
} from './data-migration-manifest.ts';
import {
  findHeldIndicators,
  keepSourcesOfHeldIndicators,
  readHeldIndicators,
} from './data-migration-publisher-work.ts';
import {
  applyRelationships,
  holdChangedRelationships,
  keepAdminTopics,
  readMigrationRelationships,
} from './data-migration-relationship-import.ts';
import { applyLegacySources } from './data-migration-sources.ts';
import {
  applyBaselineRows,
  applyIndicatorVersionRows,
  applyUpserts,
  applyVersionBatchPointers,
} from './data-migration-table-import.ts';
import { applyFingertipsGoals } from './fingertips-goals.ts';
import { type LegacySourceMap, readLegacySourceMap } from './legacy-sources.ts';
import { stageReferenceMaps } from './reference-data-maps.ts';
import { sha256 } from './sha256.ts';

export type {
  DataMigrationProgress,
  DataMigrationProgressReporter,
} from './data-migration-copy.ts';

const referenceTables = new Set(DATA_MIGRATION_REFERENCE_TABLES);
async function applyBaseline(
  tx: postgres.TransactionSql,
  directory: string,
  manifest: Extract<DataMigrationManifest, { kind: 'baseline' }>,
  report: DataMigrationProgressReporter,
  legacySourceMap: LegacySourceMap = readLegacySourceMap(),
): Promise<Record<string, { upserts: number; deletes: number }>> {
  for (const table of DATA_MIGRATION_TABLES) {
    if (referenceTables.has(table)) continue;
    const [row] = await tx.unsafe<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM "${table}"`,
    );
    if (Number(row?.count) !== 0) throw new Error(`Baseline target table ${table} is not empty`);
  }

  const changes: Record<string, { upserts: number; deletes: number }> = {};
  let indicatorVersionHasBatchPointers = false;
  for (const table of DATA_MIGRATION_TABLES) {
    const entry = manifest.tables[table];
    if (!entry) throw new Error(`Baseline has no ${table} entry`);
    if (referenceTables.has(table)) {
      changes[table] = { upserts: 0, deletes: 0 };
      continue;
    }
    if (table === 'indicator_version') {
      const { hasBatchPointers } = await applyIndicatorVersionRows(
        tx,
        directory,
        'baseline',
        { expected: entry.rows, migrationId: manifest.migration_id },
        report,
      );
      indicatorVersionHasBatchPointers = hasBatchPointers;
      const [row] = await tx.unsafe<{ count: number }[]>(
        `SELECT count(*)::int AS count FROM indicator_version`,
      );
      if (Number(row?.count) !== entry.rows)
        throw new Error(`Baseline row count failed for indicator_version`);
      await applyLegacySources(tx, directory, legacySourceMap);
      await applyFingertipsGoals(tx, 'migration_source_indicator_version');
      changes[table] = { upserts: entry.rows, deletes: 0 };
      continue;
    }
    await applyBaselineRows(tx, table, `${directory}/${entry.file}`, report);
    const [row] = await tx.unsafe<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM "${table}"`,
    );
    if (Number(row?.count) !== entry.rows)
      throw new Error(`Baseline row count failed for ${table}`);
    changes[table] = { upserts: entry.rows, deletes: 0 };
  }
  if (indicatorVersionHasBatchPointers) await applyVersionBatchPointers(tx);
  return changes;
}

async function applyIncremental(
  tx: postgres.TransactionSql,
  directory: string,
  manifest: Extract<DataMigrationManifest, { kind: 'incremental' }>,
  report: DataMigrationProgressReporter,
  legacySourceMap: LegacySourceMap = readLegacySourceMap(),
): Promise<Record<string, { upserts: number; deletes: number }>> {
  const changes: Record<string, { upserts: number; deletes: number }> = Object.fromEntries(
    DATA_MIGRATION_REFERENCE_TABLES.map((table) => [table, { upserts: 0, deletes: 0 }]),
  );
  async function stageTableDeletes(tables: readonly string[]): Promise<void> {
    for (const table of tables) {
      const entry = manifest.tables[table];
      if (!entry) throw new Error(`Incremental package has no ${table} entry`);
      await stageDeletes(
        tx,
        table,
        `${directory}/${entry.deletes.file}`,
        entry.deletes.rows,
        manifest.migration_id,
        report,
      );
    }
  }

  // Every owner is looked up before any row goes: a bridge row's owner is found through its
  // observation.
  await stageTableDeletes(DELETED_FIRST_TABLES);
  for (const table of DELETED_FIRST_TABLES) {
    changes[table] = { upserts: 0, deletes: await applyDeletes(tx, table) };
  }
  // Move changed children onto any new parent rows before deleting parents no longer in the
  // source snapshot. Deleting first would fail when an unchanged row still referenced a parent
  // until its upsert changed the foreign key.
  let indicatorVersionHasBatchPointers = false;
  for (const table of DATA_MIGRATION_TABLES) {
    if (referenceTables.has(table)) continue;
    const entry = manifest.tables[table];
    if (!entry) throw new Error(`Incremental package has no ${table} entry`);
    if (table === 'indicator_version') {
      const { hasBatchPointers, applied } = await applyIndicatorVersionRows(
        tx,
        directory,
        'upsert',
        { expected: entry.upserts.rows, migrationId: manifest.migration_id },
        report,
      );
      indicatorVersionHasBatchPointers = hasBatchPointers;
      changes[table] = { upserts: applied, deletes: 0 };
      await applyLegacySources(tx, directory, legacySourceMap);
      await applyFingertipsGoals(tx, 'migration_source_indicator_version');
      continue;
    }
    const upserts = await applyUpserts(
      tx,
      table,
      `${directory}/${entry.upserts.file}`,
      { expected: entry.upserts.rows, migrationId: manifest.migration_id },
      report,
    );
    changes[table] = { upserts, deletes: changes[table]?.deletes ?? 0 };
  }
  if (indicatorVersionHasBatchPointers) await applyVersionBatchPointers(tx);
  await stageTableDeletes(
    DATA_MIGRATION_TABLES.filter(
      (table) => !referenceTables.has(table) && !DELETED_FIRST_TABLES.includes(table),
    ),
  );
  await keepSourcesOfHeldIndicators(tx);
  await prepareVersionDeletes(tx);
  for (const table of [...DATA_MIGRATION_TABLES].reverse()) {
    if (referenceTables.has(table) || DELETED_FIRST_TABLES.includes(table)) continue;
    const deletes = await applyDeletes(tx, table);
    changes[table] = { upserts: changes[table]?.upserts ?? 0, deletes };
  }
  return changes;
}

export interface ApplyDataMigrationResult {
  applied: boolean;
  /** Short ids of the indicators Fingertips changed that were left as their publishers have them. */
  heldIndicators: number[];
  /** Those of them no publisher is working on now, which the release's full snapshot catches up. */
  readyToCatchUp: number[];
  /** Short ids of the held indicators this package brought back in line with Fingertips. */
  caughtUp: number[];
  changes: Record<string, { upserts: number; deletes: number }>;
}

/** Keeps publisher writes outside the package's version checks and relationship replacement. */
async function lockOutPublishers(tx: postgres.TransactionSql): Promise<void> {
  await tx`
    LOCK TABLE indicator, indicator_version, indicator_version_topic,
      indicator_version_classification IN SHARE ROW EXCLUSIVE MODE
  `;
}

/**
 * Applies the package to the database. An increment leaves alone any indicator a publisher has
 * worked on. The full snapshot of the increment last applied, which has the same migration id,
 * then changes only the indicators held that way that no publisher is working on any more.
 */
export async function applyDataMigration(
  tx: postgres.TransactionSql,
  directory: string,
  manifest: DataMigrationManifest,
  packageSha256: string,
  report: DataMigrationProgressReporter = () => {},
): Promise<ApplyDataMigrationResult> {
  await tx`SELECT pg_advisory_xact_lock(hashtext('fphd-data-migration'))`;
  const [existing] = await tx<
    {
      kind: DataMigrationManifest['kind'];
      packageSha256: string;
      tableChanges: ApplyDataMigrationResult['changes'];
    }[]
  >`
    SELECT kind, package_sha256 AS "packageSha256", table_changes AS "tableChanges"
    FROM data_migration WHERE id = ${manifest.migration_id}
  `;
  const [latest] = await tx<{ id: string; cutoff: Date; snapshotManifestSha256: string | null }[]>`
    SELECT id, source_cutoff_at AS cutoff, snapshot_manifest_sha256 AS "snapshotManifestSha256"
    FROM data_migration ORDER BY source_cutoff_at DESC, applied_at DESC LIMIT 1
  `;
  if (existing?.kind === 'incremental' && manifest.kind === 'baseline') {
    if (latest?.id !== manifest.migration_id) {
      throw new Error(
        `Held indicators catch up from the last release loaded; ${manifest.migration_id} is not the latest migration`,
      );
    }
    if ((await sha256(`${directory}/manifest.json`)) !== latest.snapshotManifestSha256) {
      throw new Error(
        `This is not the snapshot that ${manifest.migration_id} was built from, so held indicators cannot catch up from it`,
      );
    }
    await lockOutPublishers(tx);
    const { caughtUp, changes } = await catchUpHeldIndicators(tx, directory, manifest, report);
    if (caughtUp.length > 0) {
      await tx`
        INSERT INTO data_migration_catch_up (migration_id, package_sha256)
        VALUES (${manifest.migration_id}, ${packageSha256})
      `;
    }
    return { applied: caughtUp.length > 0, changes, caughtUp, ...(await readHeldIndicators(tx)) };
  }
  if (existing) {
    if (existing.packageSha256 !== packageSha256) {
      throw new Error(
        `Migration ${manifest.migration_id} was already applied with another package`,
      );
    }
    return {
      applied: false,
      changes: existing.tableChanges,
      caughtUp: [],
      ...(await readHeldIndicators(tx)),
    };
  }

  if (manifest.kind === 'baseline') {
    if (latest) throw new Error('A baseline can only be applied before any other data migration');
  } else {
    if (!latest || latest.id !== manifest.predecessor) {
      throw new Error(
        `Incremental predecessor ${manifest.predecessor} is not the latest migration`,
      );
    }
    if (new Date(manifest.source.cutoff_at) <= latest.cutoff) {
      throw new Error('Incremental cutoff must be strictly later than its predecessor');
    }
  }

  await lockOutPublishers(tx);

  const relationships = await keepAdminTopics(
    tx,
    await readMigrationRelationships(directory, manifest),
  );
  const heldIndicators = manifest.kind === 'incremental' ? await findHeldIndicators(tx) : [];
  await stageReferenceMaps(tx, directory, manifest, report);
  const changes =
    manifest.kind === 'baseline'
      ? await applyBaseline(tx, directory, manifest, report)
      : await applyIncremental(tx, directory, manifest, report);
  await holdChangedRelationships(tx, relationships, heldIndicators, manifest.migration_id);
  await applyRelationships(tx, manifest.kind, relationships, heldIndicators, report);
  if (manifest.kind === 'baseline') await applyBaselineHighlights(tx);
  await tx.unsafe(
    "SELECT setval('indicator_short_id_seq', GREATEST(99999, (SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END FROM indicator_short_id_seq), COALESCE((SELECT max(short_id) FROM indicator), 99999)), true)",
  );
  await tx`
    INSERT INTO data_migration
      (id, kind, package_sha256, snapshot_manifest_sha256, predecessor_id, source_snapshot_at,
       source_cutoff_at, table_changes)
    VALUES
      (${manifest.migration_id}, ${manifest.kind}, ${packageSha256},
       ${manifest.kind === 'incremental' ? manifest.snapshot_manifest_sha256 : null},
       ${manifest.predecessor},
       ${manifest.source.snapshot_at}, ${manifest.source.cutoff_at}, ${tx.json(changes)})
  `;
  return { applied: true, changes, caughtUp: [], ...(await readHeldIndicators(tx)) };
}
