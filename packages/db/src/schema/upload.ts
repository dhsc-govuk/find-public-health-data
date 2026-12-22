import { DATA_UPDATE_KINDS, type DataUpdateKind } from '@fphd/utils/data-update';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  type PgTableExtraConfigValue,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { literals, uuidPrimaryKey } from './helpers.ts';
import { indicator, indicatorVersion } from './indicator.ts';
import { actorId } from './user.ts';

/** Where an upload stands, from receipt to processing. */
export const UPLOAD_BATCH_STATUSES = ['received', 'processed', 'failed'] as const;

export type UploadBatchStatus = (typeof UPLOAD_BATCH_STATUSES)[number];

const PARTIAL_UPDATE_KINDS = DATA_UPDATE_KINDS.filter((kind) => kind !== 'replace');

export const uploadBatch = pgTable(
  'upload_batch',
  {
    id: uuidPrimaryKey(),
    indicatorId: uuid()
      .notNull()
      .references(() => indicator.id),
    // The version it was uploaded to, which keeps it even when no version points at it.
    indicatorVersionId: uuid().notNull(),
    originalFilename: text().notNull(),
    uploadedBy: actorId().notNull(),
    uploadedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    status: text({ enum: UPLOAD_BATCH_STATUSES }).notNull().default('received'),
    validationResult: jsonb(),
    blobName: text(),
    byteSize: bigint({ mode: 'number' }),
    sha256: text(),
    rowCount: integer(),
    columnNames: text().array(),
    // The kinds of update the publisher chose. Null when the indicator had no published data.
    updateKinds: text({ enum: DATA_UPDATE_KINDS }).array(),
    // How the upload's rows differ from the published version's. Null until they are compared.
    addedCount: integer(),
    revisedCount: integer(),
    correctedCount: integer(),
    // The counts below are for an upload that replaces all the data: the rows whose values it
    // changes, and the published rows it leaves out.
    replacedCount: integer(),
    removedCount: integer(),
  },
  // Annotated because indicator_version's foreign key refers back to this table.
  (t): PgTableExtraConfigValue[] => [
    check('upload_batch_status_check', sql`${t.status} IN (${literals(UPLOAD_BATCH_STATUSES)})`),
    check('upload_batch_sha256_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    // At least one kind, and never `replace` with another.
    check(
      'upload_batch_update_kinds_check',
      sql`${t.updateKinds} = ARRAY[${literals(['replace' satisfies DataUpdateKind])}]::text[] OR (cardinality(${t.updateKinds}) > 0 AND ${t.updateKinds} <@ ARRAY[${literals(PARTIAL_UPDATE_KINDS)}]::text[])`,
    ),
    // Target for the composite (batch, indicator) foreign keys of observation and indicator_version.
    unique('upload_batch_id_indicator_id_unique').on(t.id, t.indicatorId),
    // Pairing the version with indicator_id keeps a batch on a version of its own indicator.
    foreignKey({
      columns: [t.indicatorVersionId, t.indicatorId],
      foreignColumns: [indicatorVersion.id, indicatorVersion.indicatorId],
      name: 'upload_batch_indicator_version_fk',
    }),
    index('idx_upload_batch_indicator_version').on(t.indicatorVersionId),
  ],
);

/**
 * SQL that is true when an `upload_batch` row changes the published data it was compared with: it
 * adds, changes or leaves out at least one row. An upload with no counts was never compared, so it
 * counts as a change.
 *
 * It decides whether an update has new data for its task list and its data date. The read models are
 * rebuilt whenever a version's batch changes, even for the same data, because the public views show
 * only the published batch's series.
 */
export const UPLOAD_CHANGES_DATA =
  'coalesce(added_count + revised_count + corrected_count + replaced_count + removed_count, 1) > 0';

/**
 * The upload batches that make up a version's data, oldest first. A version whose data was uploaded
 * whole has one batch. An update that adds or changes rows has its published version's batches and
 * then its own. `indicator_version.upload_batch_id` is always the last batch in the list, so
 * whatever writes one writes the other.
 */
export const indicatorVersionBatch = pgTable(
  'indicator_version_batch',
  {
    indicatorVersionId: uuid().notNull(),
    position: smallint().notNull(),
    uploadBatchId: uuid().notNull(),
    indicatorId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.indicatorVersionId, t.position] }),
    // Leading with the batch, it also finds the versions that use a batch.
    unique('indicator_version_batch_upload_batch_version_unique').on(
      t.uploadBatchId,
      t.indicatorVersionId,
    ),
    // Pairing both keys with indicator_id keeps another indicator's batch out of the list.
    foreignKey({
      name: 'indicator_version_batch_version_fk',
      columns: [t.indicatorVersionId, t.indicatorId],
      foreignColumns: [indicatorVersion.id, indicatorVersion.indicatorId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'indicator_version_batch_upload_batch_fk',
      columns: [t.uploadBatchId, t.indicatorId],
      foreignColumns: [uploadBatch.id, uploadBatch.indicatorId],
    }),
    check('indicator_version_batch_position_check', sql`${t.position} >= 0`),
  ],
);
