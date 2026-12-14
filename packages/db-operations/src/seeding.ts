import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';

import { fakeUsers } from '@fphd/auth';
import { DEV_CLASS_APP_ENVS, isDevClassEnv } from '@fphd/config';
import { READ_MODEL_TABLES } from '@fphd/internal-read-models';
import { isOneOf } from '@fphd/utils/is-one-of';
import type postgres from 'postgres';
import { applyDataMigration } from './data-migration.ts';
import {
  baselineManifestSchema,
  DATA_MIGRATION_REFERENCE_TABLES,
} from './data-migration-manifest.ts';
import {
  applyFingertipsGoals,
  FINGERTIPS_GOAL_COLUMN_DEFINITIONS,
  FINGERTIPS_GOAL_COLUMNS,
} from './fingertips-goals.ts';
import {
  applyLegacyFormatAndSources,
  LEGACY_STAGED_COLUMN_DEFINITIONS,
  LEGACY_STAGED_COLUMNS,
} from './legacy-format-and-sources.ts';
import { type LegacySourceMap, mapLegacySources, readLegacySourceMap } from './legacy-sources.ts';
import { CORE_REFERENCE_TABLES, GEOGRAPHY_CORE_TABLES, SEED_TABLES } from './seed-tables.ts';
import { sha256 } from './sha256.ts';

export { SEED_TABLES } from './seed-tables.ts';

// Staged from the files but never loaded: the service keeps no table of that name.
const STAGED_ONLY_TABLES: readonly string[] = ['numerator_denominator_source'];

// Staged from the files, whose versions are pointed at the core data rows of the same name.
const CORE_DATA_TABLES: readonly string[] = [
  'ci_method',
  'comparator_method',
  ...CORE_REFERENCE_TABLES,
  ...GEOGRAPHY_CORE_TABLES,
];

/** Every table a seed writes, in load order, for a caller that analyzes them afterwards. */
export const SEEDED_TABLES = [
  ...SEED_TABLES.filter(
    (table) =>
      !STAGED_ONLY_TABLES.includes(table) &&
      !isOneOf([...CORE_REFERENCE_TABLES, ...GEOGRAPHY_CORE_TABLES], table),
  ),
  'indicator_version_source',
  'indicator_version_goal',
];

const seedDir = fileURLToPath(new URL('../data/seed/', import.meta.url));
const COPY_IDLE_TIMEOUT_MS = 300_000;

/** The COPY takes its column list from the file, so callers can check one before importing. */
export async function readCsvHeader(file: string): Promise<string[]> {
  const stream = createReadStream(file).pipe(createGunzip());
  let text = '';
  for await (const chunk of stream) {
    text += chunk.toString('utf8');
    const newline = text.indexOf('\n');
    if (newline !== -1) {
      stream.destroy();
      return text
        .slice(0, newline)
        .trim()
        .split(',')
        .map((column) => column.replace(/^"|"$/g, '').replaceAll('""', '"'));
    }
  }
  throw new Error(`No header row in ${file}`);
}

/** Loads a table's CSV into that table, or into `into`, such as a staging table. */
async function loadTable(
  sql: postgres.Sql | postgres.TransactionSql,
  table: string,
  directory: string,
  idleTimeoutMs = COPY_IDLE_TIMEOUT_MS,
  completionTimeoutMs = idleTimeoutMs,
  into = table,
): Promise<number> {
  const file = `${directory}/${table}.csv.gz`;
  const columns = await readCsvHeader(file);
  // A file exported before a migration renamed or dropped a column would otherwise fail on COPY.
  const known = await sql<{ name: string }[]>`
    SELECT attname AS name FROM pg_attribute
    WHERE attrelid = ${`"${into}"`}::regclass AND attnum > 0 AND NOT attisdropped
  `;
  const unknown = columns.filter((column) => !known.some(({ name }) => name === column));
  if (unknown.length > 0) {
    throw new Error(
      `${table}.csv.gz has columns ${table} does not: ${unknown.join(', ')}. Export it again against the current schema`,
    );
  }
  const columnList = columns.map((c) => `"${c}"`).join(', ');
  const writable = await sql
    .unsafe(`COPY "${into}" (${columnList}) FROM STDIN WITH (FORMAT csv, HEADER true)`)
    .writable();

  await streamSeedCsv(file, writable, table, idleTimeoutMs, completionTimeoutMs);
  const rows = await sql.unsafe(`SELECT count(*)::int AS count FROM "${into}"`);
  const count = Number(rows[0]?.count ?? 0);
  if (count === 0) {
    throw new Error(`COPY into "${table}" loaded no rows — check the seed CSV`);
  }
  return count;
}

/** Abort a COPY that stops making progress, including before its input reaches EOF. */
export async function streamSeedCsv(
  file: string,
  writable: Writable,
  table: string,
  idleTimeoutMs = COPY_IDLE_TIMEOUT_MS,
  completionTimeoutMs = idleTimeoutMs,
): Promise<void> {
  const decompressed = createGunzip();
  const abort = new AbortController();
  // postgres.js can leave finish unemitted if Postgres rejects COPY after the
  // stream ends. Refreshing on decompressed chunks also catches mid-stream stalls.
  let timeout: NodeJS.Timeout | undefined;
  const stopWaiting = () => clearTimeout(timeout);
  const stalled = new Promise<'stalled'>((resolve) => {
    const markStalled = () => resolve('stalled');
    timeout = setTimeout(markStalled, idleTimeoutMs).unref();
    decompressed.once('end', () => {
      stopWaiting();
      timeout = setTimeout(markStalled, completionTimeoutMs).unref();
    });
  });
  const onProgress = () => timeout?.refresh();
  decompressed.on('data', onProgress);
  const streamed = pipeline(createReadStream(file), decompressed, writable, {
    end: true,
    signal: abort.signal,
  });
  try {
    if ((await Promise.race([streamed.then(() => 'finished' as const), stalled])) === 'stalled') {
      abort.abort();
      await streamed.catch(() => undefined);
      throw new Error(`COPY into "${table}" stopped making progress`);
    }
  } finally {
    stopWaiting();
    decompressed.off('data', onProgress);
  }
}

/** Fails closed: an explicit APP_ENV is required rather than a missing value being assumed safe. */
function assertDevClassEnv(action: string, appEnv: string | undefined): void {
  if (isDevClassEnv(appEnv)) return;

  throw new Error(
    `Refusing to ${action}: APP_ENV is ${appEnv === undefined ? 'unset' : `'${appEnv}'`}; ` +
      `set it to one of ${DEV_CLASS_APP_ENVS.map((value) => `'${value}'`).join(', ')} explicitly`,
  );
}

/** The seed erases and replaces every dummy table. */
export function assertSeedingAllowed(appEnv: string | undefined, action = 'seed dummy data'): void {
  assertDevClassEnv(action, appEnv);
}

export interface ResetOptions {
  /** Set only by `db reset-production`, which an operator chooses deliberately. */
  allowProduction?: boolean;
}

// A reset erases the whole application schema but keeps the database roles, so db bootstrap isn't
// needed afterwards. Test (preview) may also be reset, so it can take a fresh Pholio baseline:
// deploy (which migrates), db import-core-data, then db migrate-live-data, none of which is gated.
// It is still never seeded. Production is reset only when the operator asks for it by name, as
// `db reset-production` does.
export function assertResetAllowed(
  appEnv: string | undefined,
  { allowProduction = false }: ResetOptions = {},
): void {
  if (appEnv === 'preview') return;
  if (appEnv === 'production' && allowProduction) return;
  assertDevClassEnv('reset', appEnv);
}

/** Rows the seed package applied per table. */
export interface DummySeedSummary {
  tables: Record<string, number>;
}

/**
 * Erase the dummy tables and the data migration ledger, then apply the committed seed with the
 * data migration's importer, inside the caller's transaction. The seed is a baseline package cut
 * from the live data, so it loads as a live baseline would; the ledger is emptied first because a
 * baseline applies only to a database no migration has touched. The core-data tables (topics) are
 * never wiped: the TRUNCATE cascades only into tables that reference the dummy ones, such as the
 * indicator-topic links themselves. Callers own the safety decision: the seed-dummy-data command
 * calls assertSeedingAllowed, and the integration harness only ever targets its own disposable
 * databases.
 */
export async function seedDummyTables(
  tx: postgres.TransactionSql,
  { oidcIssuer }: { oidcIssuer?: string | undefined } = {},
): Promise<DummySeedSummary> {
  // Read before any database work, so a bad manifest fails while the transaction has done nothing.
  const manifestPath = join(seedDir, 'manifest.json');
  const manifest = baselineManifestSchema.parse(JSON.parse(readFileSync(manifestPath, 'utf-8')));
  const packageSha256 = await sha256(manifestPath);
  await tx.unsafe(
    `TRUNCATE ${[...replacedTables(), 'data_migration'].map((t) => `"${t}"`).join(', ')} CASCADE`,
  );
  const { changes } = await applyDataMigration(tx, seedDir, manifest, packageSha256);
  if (oidcIssuer !== undefined) await linkFakeUsers(tx, oidcIssuer);
  // Freshly loaded tables have no statistics, and the planner's guesses are wrong by enough
  // to turn an indexed observation lookup into a sequential scan over the whole table.
  await tx.unsafe(`ANALYZE ${analyzableTables()}`);
  return {
    tables: Object.fromEntries(
      Object.entries(changes)
        .filter(([table]) => !DATA_MIGRATION_REFERENCE_TABLES.includes(table))
        .map(([table, { upserts }]) => [table, upserts]),
    ),
  };
}

/** Gives each fake user the identity the mock OIDC server signs them in with. */
async function linkFakeUsers(tx: postgres.TransactionSql, oidcIssuer: string): Promise<void> {
  for (const user of fakeUsers) {
    await tx`
      UPDATE app_user SET oidc_issuer = ${oidcIssuer}, oidc_subject = ${user.oid}
      WHERE id = ${user.id}
    `;
  }
}

function analyzableTables(): string {
  return [
    ...SEEDED_TABLES,
    'indicator_version_topic',
    'indicator_version_subtopic',
    'indicator_version_classification',
  ]
    .map((table) => `"${table}"`)
    .join(', ');
}

/** The tables a seed erases and refills: the dummy tables and the read models built from them. */
function replacedTables(): string[] {
  return [...SEEDED_TABLES.filter((t) => !CORE_DATA_TABLES.includes(t)), ...READ_MODEL_TABLES];
}

/** Pholio's names for the CI methods the service names differently; the rest match as they are. */
const PHOLIO_CI_METHOD_NAMES: Record<string, string> = {
  'Normal approximation': 'Wald normal approximation',
  'Other method - see below': 'Other method',
};

/** The Fingertips columns naming a version's single numerator and denominator source. */
const LEGACY_SOURCE_COLUMNS: readonly string[] = ['numerator_source_id', 'denominator_source_id'];

/** The Fingertips columns the service holds in another form, which the versions' insert leaves out. */
const LEGACY_COLUMNS: readonly string[] = [...LEGACY_STAGED_COLUMNS, ...FINGERTIPS_GOAL_COLUMNS];

/** A list the source carries its own rows of, whose versions point at the core rows instead. */
interface CoreDataLookup {
  table: 'ci_method' | 'comparator_method';
  column: 'ci_method_id' | 'comparator_method_id';
  /** The columns the source's file carries. */
  columns: string;
  label: string;
  file: string;
  /** The source's names for rows the service names differently. */
  renames: Record<string, string>;
}

const CI_METHOD_LOOKUP: CoreDataLookup = {
  table: 'ci_method',
  column: 'ci_method_id',
  columns: 'id uuid, name text, description text',
  label: 'CI method',
  file: 'data/ci-methods.json',
  renames: PHOLIO_CI_METHOD_NAMES,
};

const COMPARATOR_METHOD_LOOKUP: CoreDataLookup = {
  table: 'comparator_method',
  column: 'comparator_method_id',
  columns: 'id uuid, name text',
  label: 'comparator method',
  file: 'data/comparator-methods.json',
  renames: {},
};

const CORE_DATA_LOOKUPS = [CI_METHOD_LOOKUP, COMPARATOR_METHOD_LOOKUP];

export interface LoadedIndicatorVersions {
  ciMethods: number;
  comparatorMethods: number;
  versions: number;
  /** Rows of the source's own numerator and denominator source list. */
  legacySources: number;
  /** The providers and sources the versions were given in their place. */
  sources: number;
  /** The policy goals the versions' Fingertips targets gave. */
  goals: number;
}

/**
 * Stages the source's rows of a core data list and maps each one its staged versions name onto
 * the core row of the same name, in `source_<table>_map`, and answers how many rows the file
 * held. A row with no core counterpart stops the load rather than being dropped.
 */
async function mapToCoreData(
  tx: postgres.TransactionSql,
  { table, column, columns, label, file, renames }: CoreDataLookup,
  directory: string,
  idleTimeoutMs: number,
  completionTimeoutMs: number,
): Promise<number> {
  await tx.unsafe(`CREATE TEMP TABLE source_${table} (${columns}) ON COMMIT DROP`);
  const loaded = await loadTable(
    tx,
    table,
    directory,
    idleTimeoutMs,
    completionTimeoutMs,
    `source_${table}`,
  );

  const sourceRows = await tx.unsafe<{ id: string; name: string }[]>(`
    SELECT DISTINCT s.id, s.name FROM source_${table} s
    JOIN source_indicator_version v ON v.${column} = s.id
  `);
  const coreRows = await tx.unsafe<{ id: string; name: string }[]>(`SELECT id, name FROM ${table}`);
  const coreIds = new Map(coreRows.map(({ id, name }) => [name, id]));
  const mapping = sourceRows.map(({ id, name }) => ({
    sourceId: id,
    coreId: coreIds.get(renames[name] ?? name),
    name,
  }));
  const unmatched = mapping.filter(({ coreId }) => coreId === undefined).map(({ name }) => name);

  if (unmatched.length > 0) {
    throw new Error(
      `No core ${label} for ${unmatched.join(', ')}: add it to ${file} or map its name here, and run \`db import-core-data\``,
    );
  }

  await tx.unsafe(
    `CREATE TEMP TABLE source_${table}_map (source_id uuid, core_id uuid) ON COMMIT DROP`,
  );
  if (mapping.length > 0) {
    await tx`INSERT INTO ${tx(`source_${table}_map`)} ${tx(
      mapping.map(({ sourceId, coreId }) => ({ source_id: sourceId, core_id: coreId })),
    )}`;
  }

  const [dangling] = await tx.unsafe<{ count: number }[]>(`
    SELECT count(*)::int AS count FROM source_indicator_version v
    WHERE v.${column} IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM source_${table}_map m WHERE m.source_id = v.${column})
  `);

  if (dangling?.count) {
    throw new Error(`${dangling.count} seeded versions name a ${label} the source does not hold`);
  }

  return loaded;
}

/**
 * Loads the versions through staging tables, pointing each at the core CI method and
 * comparator method its source's rows name and giving it the core providers and sources its
 * numerator and denominator sources map to, and answers how many rows each file held. The
 * source's own ids exist nowhere else, so a direct COPY would break the foreign keys; a row
 * or source with no core counterpart stops the load rather than being dropped.
 */
export async function loadIndicatorVersions(
  tx: postgres.TransactionSql,
  directory: string,
  idleTimeoutMs = COPY_IDLE_TIMEOUT_MS,
  completionTimeoutMs = idleTimeoutMs,
  legacySourceMap: LegacySourceMap = readLegacySourceMap(),
): Promise<LoadedIndicatorVersions> {
  await tx`CREATE TEMP TABLE source_indicator_version (LIKE indicator_version INCLUDING DEFAULTS) ON COMMIT DROP`;
  await tx.unsafe(
    `ALTER TABLE source_indicator_version ${LEGACY_STAGED_COLUMN_DEFINITIONS}, ${FINGERTIPS_GOAL_COLUMN_DEFINITIONS}`,
  );
  await loadTable(
    tx,
    'indicator_version',
    directory,
    idleTimeoutMs,
    completionTimeoutMs,
    'source_indicator_version',
  );

  const ciMethods = await mapToCoreData(
    tx,
    CI_METHOD_LOOKUP,
    directory,
    idleTimeoutMs,
    completionTimeoutMs,
  );
  const comparatorMethods = await mapToCoreData(
    tx,
    COMPARATOR_METHOD_LOOKUP,
    directory,
    idleTimeoutMs,
    completionTimeoutMs,
  );

  const header = await readCsvHeader(`${directory}/indicator_version.csv.gz`);
  // The id is always carried over, so the sources below find the versions they belong to.
  const columns = ['id', ...header.filter((c) => c !== 'id' && !LEGACY_COLUMNS.includes(c))];
  const columnList = columns.map((c) => `"${c}"`).join(', ');
  const mapped = new Map<string, string>(
    CORE_DATA_LOOKUPS.map(({ table, column }) => [column, `${table}_map.core_id`]),
  );
  // Reconnect the staged pointers after their batches exist, closing the version/batch cycle.
  mapped.set('upload_batch_id', 'NULL');
  mapped.set('data_table_confirmed_at', 'NULL');
  const selectList = columns.map((c) => mapped.get(c) ?? `v."${c}"`).join(', ');
  const joins = CORE_DATA_LOOKUPS.map(
    ({ table, column }) =>
      `LEFT JOIN source_${table}_map ${table}_map ON ${table}_map.source_id = v.${column}`,
  ).join('\n    ');
  const inserted = await tx.unsafe(`
    INSERT INTO indicator_version (${columnList})
    SELECT ${selectList} FROM source_indicator_version v
    ${joins}
  `);

  const hasLegacySources = header.some((c) => LEGACY_SOURCE_COLUMNS.includes(c));
  const sources = hasLegacySources
    ? await loadLegacySources(tx, directory, idleTimeoutMs, completionTimeoutMs, legacySourceMap)
    : { legacySources: 0, sources: 0 };
  const goals = await applyFingertipsGoals(tx, 'source_indicator_version');

  return { ciMethods, comparatorMethods, versions: inserted.count, ...sources, goals };
}

/**
 * Gives the staged versions the core providers and sources their Fingertips sources map to, as
 * their numerator and denominator or their single data value.
 */
async function loadLegacySources(
  tx: postgres.TransactionSql,
  directory: string,
  idleTimeoutMs: number,
  completionTimeoutMs: number,
  legacySourceMap: LegacySourceMap,
): Promise<{ legacySources: number; sources: number }> {
  await tx`CREATE TEMP TABLE source_numerator_denominator_source (id uuid, name text, url text) ON COMMIT DROP`;
  const legacySources = await loadTable(
    tx,
    'numerator_denominator_source',
    directory,
    idleTimeoutMs,
    completionTimeoutMs,
    'source_numerator_denominator_source',
  );

  const used = await tx<{ id: string; name: string }[]>`
    SELECT s.id, s.name FROM source_numerator_denominator_source s
    WHERE s.id IN (
      SELECT numerator_source_id FROM source_indicator_version
      UNION SELECT denominator_source_id FROM source_indicator_version
    )
  `;
  const [dangling] = await tx<{ count: number }[]>`
    SELECT count(*)::int AS count FROM source_indicator_version v
    CROSS JOIN LATERAL (VALUES (v.numerator_source_id), (v.denominator_source_id)) AS p (id)
    WHERE p.id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM source_numerator_denominator_source s WHERE s.id = p.id)
  `;

  if (dangling?.count) {
    throw new Error(`${dangling.count} seeded sources name a row the source list does not hold`);
  }

  const pairs = await mapLegacySources(tx, used, legacySourceMap);

  await tx`CREATE TEMP TABLE source_pair_map (legacy_id uuid, position smallint, provider_id uuid, source_id uuid) ON COMMIT DROP`;
  if (pairs.length > 0) {
    await tx`INSERT INTO source_pair_map ${tx(
      pairs.map(({ legacyId, position, providerId, sourceId }) => ({
        legacy_id: legacyId,
        position,
        provider_id: providerId,
        source_id: sourceId,
      })),
    )}`;
  }

  const sources = await applyLegacyFormatAndSources(
    tx,
    'source_indicator_version',
    'source_pair_map',
  );

  return { legacySources, sources };
}
