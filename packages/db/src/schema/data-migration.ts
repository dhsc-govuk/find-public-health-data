import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { indicator } from './indicator.ts';

export const DATA_MIGRATION_KINDS = ['baseline', 'incremental'] as const;

/** Immutable record of each live-data package applied to this database. */
export const dataMigration = pgTable(
  'data_migration',
  {
    id: text().primaryKey(),
    kind: text({ enum: DATA_MIGRATION_KINDS }).notNull(),
    packageSha256: text().notNull(),
    /** The manifest of the full snapshot an increment was built from. Null for a baseline. */
    snapshotManifestSha256: text(),
    predecessorId: text(),
    sourceSnapshotAt: timestamp({ withTimezone: true }).notNull(),
    sourceCutoffAt: timestamp({ withTimezone: true }).notNull(),
    appliedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    tableChanges: jsonb().$type<Record<string, { upserts: number; deletes: number }>>().notNull(),
  },
  (t) => [
    check('data_migration_kind_check', sql`${t.kind} IN ('baseline', 'incremental')`),
    check('data_migration_sha256_check', sql`${t.packageSha256} ~ '^[a-f0-9]{64}$'`),
    check(
      'data_migration_snapshot_manifest_sha256_check',
      sql`${t.snapshotManifestSha256} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);

/**
 * Indicators an increment left alone because a publisher had worked on them. Each increment holds
 * only what changed since the one before, so an indicator that missed one stays held: applying a
 * later one to it would build on rows it never received.
 */
export const dataMigrationHeldIndicator = pgTable('data_migration_held_indicator', {
  indicatorId: uuid()
    .primaryKey()
    .references(() => indicator.id, { onDelete: 'cascade' }),
  sinceMigrationId: text().notNull(),
  heldAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * New rows withheld with their indicator. A later increment can change or delete one by its id
 * alone, and this is then the only record of whose it is.
 */
export const dataMigrationHeldRow = pgTable(
  'data_migration_held_row',
  {
    tableName: text().notNull(),
    rowId: uuid().notNull(),
    indicatorId: uuid()
      .notNull()
      .references(() => indicator.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.tableName, t.rowId] }),
    index('data_migration_held_row_indicator_id_idx').on(t.indicatorId),
  ],
);

/**
 * Immutable record of each full snapshot that brought held indicators back in line. It shares its
 * increment's migration id, so it has no row in `data_migration`, but it changes published data.
 */
export const dataMigrationCatchUp = pgTable(
  'data_migration_catch_up',
  {
    migrationId: text()
      .notNull()
      .references(() => dataMigration.id),
    packageSha256: text().notNull(),
    appliedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.migrationId, t.appliedAt] }),
    check('data_migration_catch_up_sha256_check', sql`${t.packageSha256} ~ '^[a-f0-9]{64}$'`),
  ],
);

/**
 * A digest of the core data files last imported, in one row. Area levels, area validity and the
 * public dimension names change by deploy rather than by publication, so the public API's cache
 * version includes it.
 */
export const coreDataVersion = pgTable(
  'core_data_version',
  {
    id: boolean().primaryKey().default(true),
    digest: text().notNull(),
    importedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('core_data_version_one_row', sql`${t.id}`),
    check('core_data_version_sha256_check', sql`${t.digest} ~ '^[a-f0-9]{64}$'`),
  ],
);
