import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  await highlightSeededIndicators(tx);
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

/**
 * The indicators Diabetes highlights on prd, by short id, as migration 0121 set them there. The
 * seed holds 241 and 93995 of them.
 */
const DIABETES_TOPIC_ID = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8';
const DIABETES_HIGHLIGHTS = [241, 93995, 94262, 94273];

/**
 * Highlights Diabetes's indicators as prd does, each the seed tags to it. Emptying the indicators
 * emptied the highlights, so the seed sets them again.
 */
async function highlightSeededIndicators(tx: postgres.TransactionSql): Promise<void> {
  await tx`
    INSERT INTO topic_highlight (topic_id, indicator_id)
    SELECT it.topic_id, i.id
    FROM indicator i
    JOIN current_published_version cpv ON cpv.indicator_id = i.id
    JOIN indicator_version_topic it
      ON it.indicator_version_id = cpv.id AND it.topic_id = ${DIABETES_TOPIC_ID}
    WHERE i.short_id = ANY(${DIABETES_HIGHLIGHTS})
  `;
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
