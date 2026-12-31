import { schema } from '@fphd/db';
import type postgres from 'postgres';
import {
  assertPackageActors,
  hasPackageShape,
  MIGRATION_USER_ID,
  receiverColumns,
  shapeStage,
  stagedValue,
} from './data-migration-actors.ts';
import {
  copyInto,
  type DataMigrationProgressReporter,
  quoteIdentifiers,
} from './data-migration-copy.ts';
import { validateMigrationHeader } from './data-migration-header.ts';
import { dataMigrationKey } from './data-migration-manifest.ts';
import { withholdPublisherRows } from './data-migration-publisher-work.ts';
import { FINGERTIPS_GOAL_COLUMN_DEFINITIONS } from './fingertips-goals.ts';
import { LEGACY_STAGED_COLUMN_DEFINITIONS } from './legacy-format-and-sources.ts';
import { needsReferenceMapping, remapReferenceColumns } from './reference-data-maps.ts';
import { readCsvHeader } from './seeding.ts';

const { UNPUBLISHED_STATUS_LITERALS } = schema;

const PHOLIO_CI_METHOD_NAMES: Record<string, string> = {
  'Normal approximation': 'Wald normal approximation',
  'Other method - see below': 'Other method',
};

// The core rows are already present with fixed UUIDs from packages/db-operations/data/*.json.
interface CoreDataLookup {
  table: 'ci_method' | 'comparator_method';
  column: 'ci_method_id' | 'comparator_method_id';
  renames: Record<string, string>;
}

const CORE_DATA_LOOKUPS: CoreDataLookup[] = [
  { table: 'ci_method', column: 'ci_method_id', renames: PHOLIO_CI_METHOD_NAMES },
  { table: 'comparator_method', column: 'comparator_method_id', renames: {} },
];

/**
 * Stages the package's rows for a core data table and builds a temp map from source IDs to the
 * live core data IDs of the same name, ready for indicator_version to join through. Maps only
 * the rows the staged versions name, so it runs after applyIndicatorVersionRows has staged
 * migration_source_indicator_version.
 */
async function stageCoreDataMap(
  tx: postgres.TransactionSql,
  { table, column, renames }: CoreDataLookup,
  directory: string,
): Promise<void> {
  const file = `${directory}/${table}.csv.gz`;
  const rawHeader = await readCsvHeader(file);
  const columnDefs = rawHeader.map((c) => `"${c.replaceAll('"', '""')}" text`).join(', ');
  await tx.unsafe(`CREATE TEMP TABLE migration_source_${table} (${columnDefs}) ON COMMIT DROP`);
  await copyInto(
    tx,
    `migration_source_${table}`,
    rawHeader,
    file,
    `staging ${table}`,
    { table, phase: 'upsert' },
    () => {},
  );

  const sourceRows = await tx.unsafe<{ id: string; name: string }[]>(`
    SELECT DISTINCT s.id, s.name FROM migration_source_${table} s
    JOIN migration_source_indicator_version v ON v.${column} = s.id::uuid
  `);
  const coreRows = await tx.unsafe<{ id: string; name: string }[]>(
    `SELECT id::text AS id, name FROM "${table}"`,
  );
  const coreIds = new Map(coreRows.map(({ id, name }) => [name, id]));
  const mapping = sourceRows.map(({ id, name }) => ({
    sourceId: id,
    coreId: coreIds.get(renames[name] ?? name),
    name,
  }));
  const unmatched = mapping.filter(({ coreId }) => coreId === undefined).map(({ name }) => name);
  if (unmatched.length > 0) {
    throw new Error(
      `No core ${table} for: ${unmatched.join(', ')}. Add it to the core data file and run \`db import-core-data\``,
    );
  }

  await tx.unsafe(
    `CREATE TEMP TABLE migration_${table}_map (source_id uuid, core_id uuid) ON COMMIT DROP`,
  );
  if (mapping.length > 0) {
    await tx`INSERT INTO ${tx(`migration_${table}_map`)} ${tx(
      mapping.map(({ sourceId, coreId }) => ({ source_id: sourceId, core_id: coreId })),
    )}`;
  }

  const [dangling] = await tx.unsafe<{ count: number }[]>(`
    SELECT count(*)::int AS count FROM migration_source_indicator_version v
    WHERE v.${column} IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM migration_${table}_map m WHERE m.source_id = v.${column})
  `);
  if (dangling?.count) {
    throw new Error(`${dangling.count} migrated versions name a ${table} the source does not hold`);
  }
}

/**
 * Which rows of a package file to load: an increment's, all of them counted against its manifest
 * and any of a held indicator withheld, or only those of a snapshot that meet a condition.
 */
export type PackageRows = { expected: number; migrationId: string } | { only: string };

/** Counts the rows staged, which for a whole file must be as many as its manifest declares. */
export async function countStaged(
  tx: postgres.TransactionSql,
  stage: string,
  rows: { expected: number | undefined } | { only: string },
  describe: (staged: number, expected: number | undefined) => string,
): Promise<number> {
  const [row] = await tx.unsafe<{ count: number }[]>(
    `SELECT count(*)::int AS count FROM "${stage}"`,
  );
  const staged = Number(row?.count ?? 0);
  if ('expected' in rows && staged !== rows.expected) {
    throw new Error(describe(staged, rows.expected));
  }
  return staged;
}

/**
 * Stages indicator_version rows (with legacy source, goal and core data columns), builds the core
 * data maps, then inserts into indicator_version with FK references rewritten to core data IDs.
 */
export async function applyIndicatorVersionRows(
  tx: postgres.TransactionSql,
  directory: string,
  phase: 'baseline' | 'upsert',
  rows: PackageRows,
  report: DataMigrationProgressReporter,
): Promise<{ hasBatchPointers: boolean; applied: number }> {
  const file = `${directory}/indicator_version.csv.gz`;
  const { rawHeader, columns } = await validateMigrationHeader(tx, 'indicator_version', file);

  await tx.unsafe(
    `CREATE TEMP TABLE migration_source_indicator_version (LIKE indicator_version INCLUDING DEFAULTS) ON COMMIT DROP`,
  );
  await tx.unsafe(
    `ALTER TABLE migration_source_indicator_version ${LEGACY_STAGED_COLUMN_DEFINITIONS}, ${FINGERTIPS_GOAL_COLUMN_DEFINITIONS}`,
  );
  await shapeStage(tx, 'indicator_version', 'migration_source_indicator_version');
  await copyInto(
    tx,
    'migration_source_indicator_version',
    rawHeader,
    file,
    `staging indicator_version`,
    { table: 'indicator_version', phase },
    report,
    'only' in rows ? rows.only : undefined,
  );

  const staged = await countStaged(
    tx,
    'migration_source_indicator_version',
    rows,
    (count, expected) => `indicator_version staged ${count} rows; package declares ${expected}`,
  );

  const [unpublished] = await tx<{ count: number }[]>`
    SELECT count(*)::int AS count FROM migration_source_indicator_version
    WHERE status IS DISTINCT FROM 'published'
  `;
  if (unpublished?.count) {
    throw new Error('Data migration contains a non-published indicator version');
  }

  const [unlocked] = await tx<{ count: number }[]>`
    SELECT count(*)::int AS count FROM migration_source_indicator_version
    WHERE is_locked IS NOT TRUE
  `;
  if (unlocked?.count) {
    throw new Error('Data migration contains an unlocked published indicator version');
  }

  const moved = await tx<{ id: string }[]>`
    SELECT existing.id FROM migration_source_indicator_version staged
    JOIN indicator_version existing ON existing.id = staged.id
    WHERE existing.indicator_id <> staged.indicator_id
    ORDER BY existing.id
    LIMIT 20
  `;
  if (moved.length > 0) {
    throw new Error(
      `Data migration would move indicator versions to another indicator (ids: ${moved.map(({ id }) => id).join(', ')})`,
    );
  }

  await assertPackageActors(tx, 'indicator_version', 'migration_source_indicator_version');
  const withheld =
    phase === 'upsert' && 'migrationId' in rows
      ? await withholdPublisherRows(
          tx,
          'indicator_version',
          'migration_source_indicator_version',
          phase,
          rows.migrationId,
        )
      : 0;

  const [draftConflict] = await tx<{ count: number }[]>`
    SELECT count(*)::int AS count FROM migration_source_indicator_version staged
    JOIN indicator_version existing ON existing.id = staged.id
    WHERE existing.status <> 'published'
  `;
  if (draftConflict?.count) {
    throw new Error('Data migration would overwrite a non-published indicator version');
  }

  const conflicts = await tx<{ shortId: number }[]>`
    SELECT DISTINCT i.short_id AS "shortId"
    FROM migration_source_indicator_version staged
    JOIN indicator i ON i.id = staged.indicator_id
    JOIN indicator_version existing ON existing.indicator_id = i.id
    WHERE existing.status IN (${tx.unsafe(UNPUBLISHED_STATUS_LITERALS)}) OR (
      (existing.id = staged.id OR existing.id IN (SELECT id FROM current_published_version))
      AND (existing.created_by IS DISTINCT FROM ${MIGRATION_USER_ID}
        OR existing.updated_by IS DISTINCT FROM ${MIGRATION_USER_ID})
    )
    ORDER BY i.short_id
  `;
  if (conflicts.length > 0) {
    throw new Error(
      `Data migration conflicts with FPHD publisher work on indicators: ${conflicts.map(({ shortId }) => shortId).join(', ')}`,
    );
  }

  for (const lookup of CORE_DATA_LOOKUPS) {
    await stageCoreDataMap(tx, lookup, directory);
  }

  const mapped = new Map<string, string>(
    CORE_DATA_LOOKUPS.map(({ table, column }) => [column, `migration_${table}_map.core_id`]),
  );
  const insertColumns = columns.filter(
    (c) => c !== 'upload_batch_id' && c !== 'data_table_confirmed_at',
  );
  const columnList = quoteIdentifiers(insertColumns);
  const selectList = insertColumns
    .map((c) => mapped.get(c) ?? stagedValue('indicator_version', c, 'v'))
    .join(', ');
  const joins = CORE_DATA_LOOKUPS.map(
    ({ table, column }) =>
      `LEFT JOIN migration_${table}_map ON migration_${table}_map.source_id = v.${column}`,
  ).join('\n    ');

  if (phase === 'baseline') {
    await tx.unsafe(`
      INSERT INTO indicator_version (${columnList})
      SELECT ${selectList} FROM migration_source_indicator_version v
      ${joins}
    `);
  } else {
    // The answer about a numerator and denominator is decided again once the versions are in
    // (see applyLegacyFormatAndSources), and a "no" left in place would refuse the definitions.
    const assignments = [
      ...insertColumns.filter((c) => c !== 'id').map((c) => `"${c}" = EXCLUDED."${c}"`),
      '"has_numerator_denominator" = NULL',
    ].join(', ');
    const conflict = assignments.length === 0 ? 'DO NOTHING' : `DO UPDATE SET ${assignments}`;
    await tx.unsafe(`
      INSERT INTO indicator_version (${columnList})
      SELECT ${selectList} FROM migration_source_indicator_version v
      ${joins}
      ON CONFLICT (id) ${conflict}
    `);
  }

  return { hasBatchPointers: columns.includes('upload_batch_id'), applied: staged - withheld };
}

/**
 * Connects staged versions after their batches exist, resolving their mutual foreign keys. A
 * package holds the whole of a version's data in one batch, so that batch becomes the version's
 * whole list, whatever it held before.
 */
export async function applyVersionBatchPointers(tx: postgres.TransactionSql): Promise<void> {
  await tx`
    UPDATE indicator_version v
    SET upload_batch_id = staged.upload_batch_id,
        data_table_confirmed_at = staged.data_table_confirmed_at
    FROM migration_source_indicator_version staged
    WHERE v.id = staged.id
  `;
  await tx`
    DELETE FROM indicator_version_batch b
    USING migration_source_indicator_version staged
    WHERE b.indicator_version_id = staged.id
  `;
  await tx`
    INSERT INTO indicator_version_batch
      (indicator_version_id, position, upload_batch_id, indicator_id)
    SELECT v.id, 0, v.upload_batch_id, v.indicator_id
    FROM indicator_version v
    JOIN migration_source_indicator_version staged ON staged.id = v.id
    WHERE v.upload_batch_id IS NOT NULL
  `;
}

/** The temp table an increment's upserts for the table are staged in, kept until it commits. */
export function upsertStage(table: string): string {
  return `data_migration_upsert_${table}`;
}

export async function applyUpserts(
  tx: postgres.TransactionSql,
  table: string,
  file: string,
  rows: PackageRows,
  report: DataMigrationProgressReporter,
): Promise<number> {
  const { rawHeader, columns } = await validateMigrationHeader(tx, table, file);

  const stage = upsertStage(table);
  await tx.unsafe(
    `CREATE TEMP TABLE "${stage}" (LIKE "${table}" INCLUDING DEFAULTS) ON COMMIT DROP`,
  );
  await shapeStage(tx, table, stage);
  await copyInto(
    tx,
    stage,
    rawHeader,
    file,
    `loading ${table} upserts`,
    { table, phase: 'upsert' },
    report,
    'only' in rows ? rows.only : undefined,
  );
  const staged = await countStaged(
    tx,
    stage,
    rows,
    (count, expected) => `${table} staged ${count} upserts; package declares ${expected}`,
  );
  await assertPackageActors(tx, table, stage);
  const withheld =
    'migrationId' in rows
      ? await withholdPublisherRows(tx, table, stage, 'upsert', rows.migrationId)
      : 0;
  if ('only' in rows && columns.includes('indicator_id')) {
    const [taken] = await tx.unsafe<{ count: number }[]>(`
      SELECT count(*)::int AS count FROM "${stage}" s JOIN "${table}" t ON t.id = s.id
      WHERE t.indicator_id <> s.indicator_id
    `);
    if (taken?.count) {
      throw new Error(
        `The snapshot would take ${taken.count} ${table} rows from another indicator`,
      );
    }
  }
  await remapReferenceColumns(tx, table, stage);
  const key = dataMigrationKey(table);
  const assignments = columns
    .filter((column) => !key.includes(column))
    .map((column) => `"${column}" = EXCLUDED."${column}"`)
    .join(', ');
  const conflict = assignments.length === 0 ? 'DO NOTHING' : `DO UPDATE SET ${assignments}`;
  await tx.unsafe(
    `INSERT INTO "${table}" ${insertStaged(table, columns, stage)} ON CONFLICT (${quoteIdentifiers(key)}) ${conflict}`,
  );
  return staged - withheld;
}

/**
 * The column list and SELECT that copy a stage's rows into its table. They add the columns the
 * receiver writes, which the stage holds as defaults. An upsert's update leaves those alone.
 */
function insertStaged(table: string, columns: readonly string[], stage: string): string {
  const inserted = [...columns, ...receiverColumns(table)];
  const values = inserted.map((column) => stagedValue(table, column, 's')).join(', ');
  return `(${quoteIdentifiers(inserted)}) SELECT ${values} FROM "${stage}" s`;
}

/**
 * Loads a baseline table's rows. Most are copied straight in; a table whose package rows differ
 * from its own, by naming their writer or carrying a column it lacks, is staged first.
 */
export async function applyBaselineRows(
  tx: postgres.TransactionSql,
  table: string,
  file: string,
  report: DataMigrationProgressReporter,
): Promise<void> {
  const { rawHeader, columns } = await validateMigrationHeader(tx, table, file);
  const progress = { table, phase: 'baseline' } as const;
  if (!hasPackageShape(table) && !needsReferenceMapping(table)) {
    await copyInto(tx, table, columns, file, `COPY into ${table}`, progress, report);
    return;
  }

  const stage = `data_migration_baseline_${table}`;
  await tx.unsafe(
    `CREATE TEMP TABLE "${stage}" (LIKE "${table}" INCLUDING DEFAULTS) ON COMMIT DROP`,
  );
  await shapeStage(tx, table, stage);
  // The table is complete once its rows are in it, not once the file is copied.
  const staging: DataMigrationProgressReporter = (event) => {
    if (event.state !== 'complete') report(event);
  };
  await copyInto(tx, stage, rawHeader, file, `staging ${table}`, progress, staging);
  await assertPackageActors(tx, table, stage);
  await remapReferenceColumns(tx, table, stage);
  // For observations the insert takes longer than the copy, so it says when it starts.
  report({ ...progress, state: 'inserting' });
  await tx.unsafe(`INSERT INTO "${table}" ${insertStaged(table, columns, stage)}`);
  report({ ...progress, state: 'complete' });
  // Observations are most of a baseline, so their copy goes once they are in.
  await tx.unsafe(`DROP TABLE "${stage}"`);
}
