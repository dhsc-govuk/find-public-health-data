import { type Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import {
  createDbFromTransaction,
  type Database,
  dimensionKey,
  schema,
  type Transaction,
} from '@fphd/db';
import {
  type Actor,
  type AuditChanges,
  type AuditEntry,
  changesBetween,
  listChanges,
  recordAudit,
  rowOf,
} from '@fphd/db/audit-log';
import { sql } from 'drizzle-orm';
import type { TransactionSql } from 'postgres';

import { replaceVersionBatches } from '../indicator-version-batches-repository.ts';
import { type DataTableEvent, readDataTable } from './data-table.ts';
import { columnsOf, type DataTableColumn } from './data-table-columns.ts';
import { createProblemTally } from './data-table-problems.ts';
import { type DataTableReferences, type DataTableRow, NUMBER_COLUMNS } from './data-table-rows.ts';
import { cancellable } from './data-upload-cancellation.ts';
import {
  changesNothing,
  changesPart,
  countChanges,
  formerAreaIdsOf,
  matchPublishedRows,
  mismatchedRows,
  publishedDataOf,
  recordReplacedRows,
  removeUnchangedRows,
  type UpdateCounts,
  type UpdateKinds,
} from './data-upload-changes-repository.ts';
import { DATA_TABLE_PROBLEM_ITEMS, type DataTableProblem } from './data-upload-contract.ts';
import { loadDataTableReferences } from './data-upload-repository.ts';
import { elapsedMs, TimedUploadError, timed, type UploadTimings } from './data-upload-timings.ts';

const { UNPUBLISHED_STATUS_LITERALS, uploadBatch } = schema;

// Scopes the per-draft upload locks within the two-key advisory lock space.
const UPLOAD_LOCK_NAMESPACE = 0x75706c64; // 'upld'

/**
 * Holds the indicator's upload lock until the transaction ends, so an upload that starts meanwhile
 * waits for it. Answers false, without waiting, while an upload is running.
 */
export async function tryUploadLock(tx: Transaction, indicatorId: string): Promise<boolean> {
  const [row] = (await tx.execute(
    sql`SELECT pg_try_advisory_xact_lock(${UPLOAD_LOCK_NAMESPACE}, hashtext(${indicatorId})) AS locked`,
  )) as unknown as { locked: boolean }[];
  return row?.locked === true;
}

/** A stored file about to be processed into the batch named by `batchId`. */
export interface DataUpload {
  batchId: string;
  indicatorId: string;
  blobName: string;
  originalFilename: string;
  byteSize: number;
  sha256: string;
  actor: Actor;
  updateKinds: UpdateKinds;
}

export type ProcessDataUploadResult = (
  | {
      ok: true;
      /** The rows stored in the batch. A row that changes nothing in an update to part of the data
       * is not stored. */
      rowCount: number;
      /** What the rows change, or null for an indicator with nothing published. */
      counts: UpdateCounts | null;
      deletedBlobNames: string[];
    }
  | { ok: false; reason: 'invalid'; problems: DataTableProblem[]; deletedBlobNames: string[] }
  | { ok: false; reason: 'locked' | 'no_draft' }
) & { timings: UploadTimings };

const STAGED_COLUMNS = [
  'line',
  'area_id',
  'from_date',
  'to_date',
  'value',
  'count',
  'numerator',
  'denominator',
  'lower_ci_95',
  'upper_ci_95',
  'lower_ci_998',
  'upper_ci_998',
  'sex_id',
  'age_id',
  'category_id',
  'note_type_id',
  'change_type',
  'dimension_key',
] as const;

/** A row in COPY's text format. Every value is an id, a date or a validated number. */
function stagedLine(row: DataTableRow): string {
  const dimensionIds = [row.sexId, row.ageId, row.categoryId].filter((id) => id !== null);
  const values = [
    String(row.line),
    row.areaId,
    row.fromDate,
    row.toDate,
    row.value,
    row.count,
    row.numerator,
    row.denominator,
    row.lower_ci_95,
    row.upper_ci_95,
    row.lower_ci_998,
    row.upper_ci_998,
    row.sexId,
    row.ageId,
    row.categoryId,
    row.noteTypeId,
    row.changeType,
    dimensionKey(dimensionIds),
  ];
  return `${values.map((value) => value ?? '\\N').join('\t')}\n`;
}

// Rows go to the database in chunks of about this many characters rather than one write each.
const COPY_CHUNK = 64 * 1024;

/**
 * Stores the file's rows under a new batch and points the draft at it, in one transaction
 * under a lock per draft, so concurrent uploads queue. A refused file keeps its batch, marked
 * failed with its problems, and loads nothing. Either way the uploads it replaces are deleted
 * (see deleteEarlierBatches) and their blob names returned for deleting after commit. Answers
 * how long each stage took; a failure part way throws `TimedUploadError` with the stages reached.
 */
export async function processDataUpload(
  db: Database,
  upload: DataUpload,
  openFile: () => Promise<Readable>,
  signal: AbortSignal,
): Promise<ProcessDataUploadResult> {
  const references = await loadDataTableReferences(db);
  let finished = 0;

  try {
    const result = await db.$client.begin(async (tx) => {
      const loaded = await loadInTransaction(tx, upload, openFile, signal, references);
      finished = performance.now();
      return loaded;
    });
    return { ...result, timings: { ...result.timings, commitMs: elapsedMs(finished) } };
  } catch (error) {
    const timings = error instanceof TimedUploadError ? error.timings : {};
    const cause = error instanceof TimedUploadError ? error.cause : error;
    if (cause instanceof DraftGoneError) return { ok: false, reason: cause.reason, timings };
    throw error instanceof TimedUploadError ? error : new TimedUploadError(timings, error);
  }
}

// How long the analyze waits for another analyze or vacuum of observation to finish. Another
// upload's analyze takes a second or two, and autovacuum gives way. A vacuum that does not give way,
// such as one preventing transaction ID wraparound, can run for hours.
const ANALYZE_LOCK_TIMEOUT = '5s';

// How long the analyze may take in all, so that a slow one cannot hold its connection for good. It
// reads a sample of about 30,000 pages: a second or two when they are cached, but much longer from a
// slow disk. Nobody waits for it, so the limit leaves plenty of room.
const ANALYZE_STATEMENT_TIMEOUT = '2min';

/**
 * Refreshes the planner's statistics for observation and observation_superseded after an upload has
 * loaded a batch, and answers the whole milliseconds it took.
 *
 * Autovacuum analyzes observation only once about a tenth of its rows have changed, and a single
 * upload is far smaller than that. Without fresh statistics the planner may expect a new batch to
 * have almost no rows, and the read-model rebuild at publication can then pick a plan that takes
 * minutes instead of seconds. Run this after the upload has committed: inside its transaction the
 * analyze would hold its lock until the commit, and other uploads' analyzes would queue behind it.
 */
export async function analyzeObservations(db: Database): Promise<number> {
  const [, ms] = await timed(() =>
    db.$client.begin(async (tx) => {
      await tx`
        SELECT set_config('lock_timeout', ${ANALYZE_LOCK_TIMEOUT}, true),
          set_config('statement_timeout', ${ANALYZE_STATEMENT_TIMEOUT}, true)`;
      await tx`ANALYZE observation, observation_superseded`;
    }),
  );
  return ms;
}

/** The draft stopped being an editable draft while its upload loaded, so nothing is kept. */
class DraftGoneError extends Error {
  readonly reason: 'locked' | 'no_draft';

  constructor(reason: 'locked' | 'no_draft') {
    super('The draft was no longer an editable draft when its upload finished loading');
    this.name = 'DraftGoneError';
    this.reason = reason;
  }
}

/**
 * The refusal of a load by the version it loaded into. A version still unpublished refused it for
 * being locked, even if withdrawn since; one published or deleted has no draft to give.
 */
async function draftGone(tx: TransactionSql, versionId: string): Promise<DraftGoneError> {
  const [draft] = await tx`
    SELECT 1 FROM indicator_version WHERE id = ${versionId} AND status IN (${tx.unsafe(UNPUBLISHED_STATUS_LITERALS)})`;
  return new DraftGoneError(draft === undefined ? 'no_draft' : 'locked');
}

/** The transaction's work, answering how long each stage took or failing with the stages reached. */
async function loadInTransaction(
  tx: TransactionSql,
  upload: DataUpload,
  openFile: () => Promise<Readable>,
  signal: AbortSignal,
  references: DataTableReferences,
): Promise<ProcessDataUploadResult> {
  let timings: UploadTimings = {};
  const time = async <T>(stage: keyof UploadTimings, step: () => Promise<T>): Promise<T> => {
    const [result, ms] = await timed(step);
    timings = { ...timings, [stage]: ms };
    return result;
  };

  try {
    await time(
      'lockWaitMs',
      () =>
        tx`SELECT pg_advisory_xact_lock(${UPLOAD_LOCK_NAMESPACE}, hashtext(${upload.indicatorId}))`,
    );

    // No row lock: the upload lock queues the only other writer of the pointer, and section
    // saves on the draft carry on while the file loads.
    const [draft] = await tx<{ id: string; isLocked: boolean }[]>`
      SELECT id, is_locked AS "isLocked"
      FROM indicator_version
      WHERE indicator_id = ${upload.indicatorId} AND status IN (${tx.unsafe(UNPUBLISHED_STATUS_LITERALS)})`;

    if (draft === undefined) return { ok: false, reason: 'no_draft', timings };
    if (draft.isLocked) return { ok: false, reason: 'locked', timings };

    await tx`
      INSERT INTO upload_batch
        (id, indicator_id, indicator_version_id, original_filename, uploaded_by, blob_name, byte_size, sha256,
          update_kinds)
      VALUES (${upload.batchId}, ${upload.indicatorId}, ${draft.id}, ${upload.originalFilename},
        ${upload.actor.userId}, ${upload.blobName}, ${upload.byteSize}, ${upload.sha256},
        ${upload.updateKinds === null ? null : [...upload.updateKinds]}::text[])`;

    const published = await publishedDataOf(tx, upload.indicatorId);
    const formerAreaIds = await formerAreaIdsOf(tx, published);
    const updateReferences = {
      ...references,
      areaIds: new Map([...references.areaIds, ...formerAreaIds]),
    };
    const staged = await time('stageMs', async () =>
      stageRows(tx, readDataTable(await openFile(), updateReferences), signal),
    );
    const duplicates = await time('duplicatesMs', () => duplicateRows(tx, signal));
    const columns = columnsOf(staged.columnNames);
    const unusable = [...staged.problems, ...duplicates];
    // Rows are matched only once every row can be read and none repeats another.
    const problems =
      unusable.length > 0
        ? unusable
        : await time('matchMs', async () => {
            await matchPublishedRows(tx, published, upload.updateKinds, columns, signal);
            return mismatchedRows(
              tx,
              { id: draft.id, indicatorId: upload.indicatorId },
              published,
              upload.updateKinds,
              signal,
            );
          });

    if (problems.length > 0) {
      // Drizzle's client passes json parameters through unserialised, so they are sent as text.
      const [refused] = await tx<BatchRow[]>`
        UPDATE upload_batch
        SET status = 'failed', validation_result = ${JSON.stringify(problems)}::jsonb, column_names = ${staged.columnNames}
        WHERE id = ${upload.batchId}
        RETURNING to_jsonb(new) AS row`;
      // Held until commit, so the version cannot stop being a draft before the failure is kept.
      const [stillDraft] = await tx`
        SELECT id FROM indicator_version
        WHERE id = ${draft.id} AND status IN (${tx.unsafe(UNPUBLISHED_STATUS_LITERALS)}) AND NOT is_locked FOR SHARE`;
      if (stillDraft === undefined) throw await draftGone(tx, draft.id);
      const deleted = await time('deleteEarlierMs', () =>
        deleteEarlierBatches(tx, draft.id, upload.batchId, 'failed', signal),
      );
      await recordAudit(tx, upload.actor, batchEntries('upload_batch.refused', refused, deleted));
      signal.throwIfAborted();
      return {
        ok: false,
        reason: 'invalid',
        problems,
        deletedBlobNames: blobNames(deleted),
        timings,
      };
    }

    const { updateKinds } = upload;
    const isPart = changesPart(updateKinds);
    const counts =
      updateKinds === null
        ? null
        : await time('countMs', () => countChanges(tx, published, updateKinds, signal));
    if (isPart) await time('unchangedMs', () => removeUnchangedRows(tx, signal));
    const rowCount =
      isPart && counts !== null
        ? counts.addedCount + counts.revisedCount + counts.correctedCount
        : staged.rowCount;

    // Fingertips data has details a file can't hold. A replacement by the same data changes nothing
    // the public can see, so it keeps them, as an update to part of the data does.
    const keepsPublished = isPart || (counts !== null && changesNothing(counts));
    const inserts = await time('insertMs', () =>
      loadStagedRows(tx, upload, columns, keepsPublished, signal),
    );
    timings = { ...timings, ...inserts };
    if (isPart) {
      await time('replacedMs', () => recordReplacedRows(tx, upload.batchId, updateKinds, signal));
    }
    const [loaded] = await tx<BatchRow[]>`
      UPDATE upload_batch
      SET status = 'processed', row_count = ${rowCount}, column_names = ${staged.columnNames},
        added_count = ${counts?.addedCount ?? null}, revised_count = ${counts?.revisedCount ?? null},
        corrected_count = ${counts?.correctedCount ?? null},
        replaced_count = ${counts?.replacedCount ?? null},
        removed_count = ${counts?.removedCount ?? null}
      WHERE id = ${upload.batchId}
      RETURNING to_jsonb(new) AS row`;
    // The imported formatting describes the imported data, so different data clears it.
    const updated = await tx`
      UPDATE indicator_version
      SET fingertips_formatting = ${
        keepsPublished
          ? tx`(SELECT p.fingertips_formatting FROM indicator_version p WHERE p.id = ${published.versionId})`
          : tx`NULL`
      },
        updated_at = now(), updated_by = ${upload.actor.userId}
      WHERE id = ${draft.id} AND status IN (${tx.unsafe(UNPUBLISHED_STATUS_LITERALS)}) AND NOT is_locked`;
    if (updated.count === 0) throw await draftGone(tx, draft.id);
    const uploadBatchIds = isPart ? [...published.batchIds, upload.batchId] : [upload.batchId];
    const replacedBatchIds = await replaceVersionBatches(
      createDbFromTransaction(tx),
      { id: draft.id, indicatorId: upload.indicatorId },
      uploadBatchIds,
    );

    const deleted = await time('deleteEarlierMs', () =>
      deleteEarlierBatches(tx, draft.id, upload.batchId, 'all', signal),
    );
    await recordAudit(
      tx,
      upload.actor,
      batchEntries(
        'upload_batch.loaded',
        loaded,
        deleted,
        listChanges({ uploadBatchIds: replacedBatchIds }, { uploadBatchIds }),
      ),
    );
    // Abandoned after its last statement, the upload still rolls back rather than commit.
    signal.throwIfAborted();

    return { ok: true, rowCount, counts, deletedBlobNames: blobNames(deleted), timings };
  } catch (error) {
    throw new TimedUploadError(timings, error);
  }
}

/** Streams the readable rows into a temporary table and tallies everything wrong with the rest. */
export async function stageRows(
  tx: TransactionSql,
  events: AsyncIterable<DataTableEvent>,
  signal: AbortSignal,
): Promise<{ rowCount: number; columnNames: string[]; problems: DataTableProblem[] }> {
  await tx`
    CREATE TEMPORARY TABLE upload_row (
      id uuid NOT NULL DEFAULT uuidv7(),
      line integer NOT NULL,
      area_id uuid NOT NULL,
      from_date date NOT NULL,
      to_date date NOT NULL,
      value double precision,
      count double precision,
      numerator double precision,
      denominator double precision,
      lower_ci_95 double precision,
      upper_ci_95 double precision,
      lower_ci_998 double precision,
      upper_ci_998 double precision,
      sex_id uuid,
      age_id uuid,
      category_id uuid,
      note_type_id uuid,
      change_type text,
      dimension_key text NOT NULL
    ) ON COMMIT DROP`;

  const copy = await tx`COPY upload_row (${tx(STAGED_COLUMNS)}) FROM STDIN`.writable();
  const tally = createProblemTally();
  let rowCount = 0;
  let columnNames: string[] = [];

  await pipeline(
    events,
    async function* (source: AsyncIterable<DataTableEvent>) {
      let chunk = '';
      for await (const event of source) {
        if (event.kind === 'columns') {
          columnNames = event.names;
        } else if (event.kind === 'finding') {
          tally.add(event.finding);
        } else {
          rowCount += 1;
          chunk += stagedLine(event.row);
          if (chunk.length >= COPY_CHUNK) {
            yield chunk;
            chunk = '';
          }
        }
      }
      if (chunk !== '') yield chunk;
    },
    endedUnawaited(copy),
    { signal },
  );

  // Runs once the COPY has, so it fails if the server refused the rows.
  try {
    await tx`SELECT 1`;
  } catch (error) {
    throw new Error('The rows could not be copied into the staging table', { cause: error });
  }

  return { rowCount, columnNames, problems: tally.problems() };
}

/**
 * Writes through to a COPY stream and ends it without waiting for it to finish: postgres.js
 * drops a refusal the server sends after the last write, and the stream then never finishes.
 */
function endedUnawaited(copy: Writable): Writable {
  const writer = new Writable({
    write(chunk, _encoding, callback) {
      copy.write(chunk, callback);
    },
    final(callback) {
      copy.end();
      callback();
    },
    destroy(error, callback) {
      // An abandoned upload fails the COPY; a finished one leaves it be.
      if (error !== null) copy.destroy(error);
      callback(error);
    },
  });
  copy.on('error', (error) => writer.destroy(error));
  return writer;
}

/** Rows repeating an earlier row's area, period and dimension values: the natural key. */
async function duplicateRows(tx: TransactionSql, signal: AbortSignal): Promise<DataTableProblem[]> {
  const query = tx<{ line: number; total: string }[]>`
    SELECT line, count(*) OVER () AS total
    FROM (
      SELECT line, row_number() OVER (
        PARTITION BY area_id, from_date, to_date, dimension_key ORDER BY line
      ) AS occurrence
      FROM upload_row
    ) r
    WHERE occurrence > 1
    ORDER BY line
    LIMIT ${DATA_TABLE_PROBLEM_ITEMS}`;
  const repeats = await cancellable(signal, query);

  const [first] = repeats;
  if (first === undefined) return [];

  return [
    {
      code: 'duplicate_rows',
      items: repeats.map(({ line }) => String(line)),
      count: Number(first.total),
    },
  ];
}

/**
 * Inserts the staged rows into the batch. With `keepsPublished`, a row that matches a published one
 * keeps what the file doesn't say: the period type, whether it is in the current series and the
 * second denominator, which no file has, and the columns this file leaves out.
 *
 * A changed row that the file gives no value, or a disclosure note, keeps none of the published
 * figures. A publisher who suppresses a value may not have a column for its count, and keeping the
 * count would leave the suppressed figure public.
 */
async function loadStagedRows(
  tx: TransactionSql,
  upload: DataUpload,
  columns: readonly DataTableColumn[],
  keepsPublished: boolean,
  signal: AbortSignal,
): Promise<Pick<UploadTimings, 'observationMs' | 'dimensionMs' | 'noteMs'>> {
  const isKept = (column: DataTableColumn) => keepsPublished && !columns.includes(column);
  // A row's own figure, or for a column the file leaves out, the published one unless it is withheld.
  const publishedFigure = (column: string) => `CASE WHEN NOT w.is_withheld THEN o.${column} END`;
  const numbers = tx.unsafe(
    NUMBER_COLUMNS.map((column) => (isKept(column) ? publishedFigure(column) : `r.${column}`)).join(
      ', ',
    ),
  );

  const observations = tx`
    INSERT INTO observation (
      id, indicator_id, area_id, from_date, to_date, upload_batch_id, dimension_key,
      ${tx(NUMBER_COLUMNS)}${keepsPublished ? tx`, period_type, is_current_series, denominator_2` : tx``}
    )
    SELECT
      r.id, ${upload.indicatorId}, r.area_id, r.from_date, r.to_date, ${upload.batchId},
      r.dimension_key, ${numbers}
      ${keepsPublished ? tx`, o.period_type, coalesce(o.is_current_series, true), ${tx.unsafe(publishedFigure('denominator_2'))}` : tx``}
    FROM upload_row r
    ${
      keepsPublished
        ? tx`LEFT JOIN upload_match m ON m.row_id = r.id
             LEFT JOIN observation o ON o.id = m.observation_id
             CROSS JOIN LATERAL (
               SELECT coalesce(m.is_changed AND (
                 r.value IS NULL
                 OR r.note_type_id IN (SELECT id FROM note_type WHERE category = 'disclosure')
               ), false) AS is_withheld
             ) w`
        : tx``
    }`;
  const dimensions = tx`
    INSERT INTO observation_dimension (observation_id, dimension_value_id, dimension_type_id)
    SELECT r.id, dv.id, dv.dimension_type_id
    FROM upload_row r
    CROSS JOIN LATERAL (VALUES (r.sex_id), (r.age_id), (r.category_id)) AS v (id)
    JOIN dimension_value dv ON dv.id = v.id`;
  const notes = isKept('value_note')
    ? tx`
        INSERT INTO observation_note (observation_id, note_type_id)
        SELECT r.id, n.note_type_id
        FROM upload_row r
        JOIN upload_match m ON m.row_id = r.id
        JOIN observation_note n ON n.observation_id = m.observation_id`
    : tx`
        INSERT INTO observation_note (observation_id, note_type_id)
        SELECT id, note_type_id FROM upload_row WHERE note_type_id IS NOT NULL`;

  // Each is sent only when awaited, so they run in turn.
  const [, observationMs] = await timed(() => cancellable(signal, observations));
  const [, dimensionMs] = await timed(() => cancellable(signal, dimensions));
  const [, noteMs] = await timed(() => cancellable(signal, notes));
  return { observationMs, dimensionMs, noteMs };
}

/** A batch row as the database gives it in JSON, for the audit log. */
type BatchRow = { row: Record<string, unknown> };

/**
 * The entries for an upload: its own batch, every column after, and each batch it replaced,
 * every column before. The batch names its indicator and version, so their histories find it. A
 * loaded batch's entry also has the change to its version's list of batches.
 */
function batchEntries(
  action: 'upload_batch.loaded' | 'upload_batch.refused',
  batch: BatchRow | undefined,
  deleted: readonly BatchRow[],
  versionChanges: AuditChanges = {},
): AuditEntry[] {
  if (batch === undefined) throw new Error(`${action} wrote no batch`);

  return [
    {
      action,
      entityId: String(batch.row.id),
      changes: { ...changesBetween(null, rowOf(uploadBatch, batch.row)), ...versionChanges },
    },
    ...deleted.map(({ row }) => ({
      action: 'upload_batch.deleted' as const,
      entityId: String(row.id),
      changes: changesBetween(rowOf(uploadBatch, row), null),
    })),
  ];
}

function blobNames(deleted: readonly BatchRow[]): string[] {
  return deleted.flatMap(({ row }) => (typeof row.blob_name === 'string' ? [row.blob_name] : []));
}

/**
 * Deletes the draft's earlier uploads, with their rows, now a newer one replaces them: every one
 * after a load, the failed ones after a failure. A batch uploaded to another version is kept, such
 * as the published batches an update draft started from. So is one that any version points at or
 * has in its list. Answers the deleted batches, whose blobs are deleted after commit.
 */
async function deleteEarlierBatches(
  tx: TransactionSql,
  draftId: string,
  newBatchId: string,
  which: 'all' | 'failed',
  signal: AbortSignal,
): Promise<BatchRow[]> {
  const earlier = await tx<{ id: string }[]>`
    SELECT id
    FROM upload_batch b
    WHERE b.indicator_version_id = ${draftId}
      AND b.id <> ${newBatchId}
      ${which === 'failed' ? tx`AND b.status = 'failed'` : tx``}
      AND NOT EXISTS (SELECT 1 FROM indicator_version v WHERE v.upload_batch_id = b.id)
      AND NOT EXISTS (SELECT 1 FROM indicator_version_batch l WHERE l.upload_batch_id = b.id)`;

  if (earlier.length === 0) return [];

  const ids = earlier.map(({ id }) => id);
  await cancellable(
    signal,
    tx`DELETE FROM observation WHERE upload_batch_id = ANY(${ids}::uuid[])`,
  );
  return cancellable(
    signal,
    tx<BatchRow[]>`
      DELETE FROM upload_batch WHERE id = ANY(${ids}::uuid[])
      RETURNING to_jsonb(old) AS row`,
  );
}
