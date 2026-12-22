import { createDbFromTransaction, schema } from '@fphd/db';
import type { DataUpdateKind, ObservationChangeType } from '@fphd/utils/data-update';
import { periodLabel } from '@fphd/utils/period-label';
import { type PublicYearType, shownYearType } from '@fphd/utils/period-type';
import { eq } from 'drizzle-orm';
import type { TransactionSql } from 'postgres';

import { versionBatchIdsOf } from '../indicator-version-batches-repository.ts';
import type { DataTableColumn } from './data-table-columns.ts';
import { ALL_AGES_NAME, ALL_SEXES_NAME, NUMBER_COLUMNS } from './data-table-rows.ts';
import { cancellable } from './data-upload-cancellation.ts';
import {
  DATA_TABLE_PROBLEM_CODES,
  DATA_TABLE_PROBLEM_ITEMS,
  type DataTableProblem,
  type DataTableProblemCode,
} from './data-upload-contract.ts';

const { currentPublishedVersion, indicatorVersion } = schema;

/** The kinds of update a publisher chose, or null for an indicator with nothing published. */
export type UpdateKinds = readonly DataUpdateKind[] | null;

/** What an upload to an update draft is compared with. Every update starts from this data. */
export interface PublishedData {
  /** The published version, or null for an indicator that has never been published. */
  versionId: string | null;
  /** The version's whole list of batches, oldest first. */
  batchIds: string[];
  /** The first date the public can see data from, or null when they can see it all. */
  publishedFrom: string | null;
}

/** How many of an upload's rows change the published data, saved on its batch. */
export interface UpdateCounts {
  addedCount: number;
  revisedCount: number;
  correctedCount: number;
  /** For an upload that replaces all the data: the published rows whose figures it changes. */
  replacedCount: number;
  /** For an upload that replaces all the data: the published rows it leaves out. */
  removedCount: number;
}

/** True when the upload adds to or changes the published data rather than replacing all of it. */
export function changesPart(kinds: UpdateKinds): kinds is readonly DataUpdateKind[] {
  return kinds !== null && !kinds.includes('replace');
}

/** True when the counts of an upload compared with the published data say it is the same. */
export function changesNothing(counts: UpdateCounts): boolean {
  return Object.values(counts).every((count) => count === 0);
}

/** The change types a row may have for the kinds of update chosen. */
function changeTypesOf(kinds: UpdateKinds): ObservationChangeType[] {
  return [
    ...(kinds?.includes('revise') ? (['revised'] as const) : []),
    ...(kinds?.includes('correct') ? (['corrected'] as const) : []),
  ];
}

export async function publishedDataOf(
  tx: TransactionSql,
  indicatorId: string,
): Promise<PublishedData> {
  const db = createDbFromTransaction(tx);
  const [version] = await db
    .select({ id: indicatorVersion.id, publishedFrom: indicatorVersion.publishedFrom })
    .from(currentPublishedVersion)
    .innerJoin(indicatorVersion, eq(indicatorVersion.id, currentPublishedVersion.id))
    .where(eq(currentPublishedVersion.indicatorId, indicatorId));

  if (version === undefined) return { versionId: null, batchIds: [], publishedFrom: null };

  return {
    versionId: version.id,
    batchIds: await versionBatchIdsOf(db, version.id),
    publishedFrom: version.publishedFrom,
  };
}

/**
 * The areas by code that the published data has rows for but that are no longer current, such as
 * abolished wards and closed GP practices. An update's file can have rows for these areas, new ones
 * included, so the indicator's older data can be completed as well as changed. Any other area that
 * is not current is refused, as it is for a new indicator.
 */
export async function formerAreaIdsOf(
  tx: TransactionSql,
  { batchIds }: PublishedData,
): Promise<ReadonlyMap<string, string>> {
  if (batchIds.length === 0) return new Map();
  const areas = await tx<{ code: string; id: string }[]>`
    SELECT a.code, a.id FROM area a
    WHERE NOT a.is_current AND EXISTS (
      SELECT 1 FROM observation o
      WHERE o.area_id = a.id AND o.upload_batch_id = ANY(${[...batchIds]}::uuid[])
    )`;
  return new Map(areas.map(({ code, id }) => [code, id]));
}

/**
 * The observation `o` is part of the data the batches make up. It is the rule that
 * `visibleObservations` in `@fphd/internal-read-models` applies, which explains `OFFSET 0`, but rows
 * from before the start date count here: the public can't see them, and an update can change them.
 */
function isPublished(tx: TransactionSql, batchIds: readonly string[]) {
  const ids = [...batchIds];
  return tx`o.upload_batch_id = ANY(${ids}::uuid[])
    ${
      ids.length < 2
        ? tx``
        : tx`AND NOT EXISTS (
            SELECT 1 FROM observation_superseded s
            WHERE s.observation_id = o.id AND s.superseded_by = ANY(${ids}::uuid[])
            OFFSET 0
          )`
    }`;
}

/**
 * Records in the temporary table `upload_match` the published row each staged row is for: the one
 * with the same area, dates and dimension values. The match says if the staged row changes any
 * figure or the value note. An update to part of the data keeps the published figures of a column
 * the file doesn't have, so that column is not compared.
 *
 * A row's `period_type` is not matched, because a file can't give one. No two published rows of an
 * indicator differ only by it.
 */
export async function matchPublishedRows(
  tx: TransactionSql,
  { batchIds, publishedFrom }: PublishedData,
  kinds: UpdateKinds,
  columns: readonly DataTableColumn[],
  signal: AbortSignal,
): Promise<void> {
  await tx`
    CREATE TEMPORARY TABLE upload_match (
      row_id uuid NOT NULL,
      observation_id uuid NOT NULL,
      is_hidden boolean NOT NULL,
      is_changed boolean NOT NULL
    ) ON COMMIT DROP`;
  if (batchIds.length === 0) return;

  const isCompared = (column: DataTableColumn) => !changesPart(kinds) || columns.includes(column);
  const numbers = NUMBER_COLUMNS.filter(isCompared);
  const numbersOf = (table: 'r' | 'o') =>
    tx.unsafe(numbers.map((column) => `${table}.${column}`).join(', '));

  await cancellable(
    signal,
    tx`
      INSERT INTO upload_match (row_id, observation_id, is_hidden, is_changed)
      SELECT r.id, o.id, coalesce(o.from_date < ${publishedFrom}::date, false),
        ROW(${numbersOf('r')}) IS DISTINCT FROM ROW(${numbersOf('o')})
        ${
          isCompared('value_note')
            ? tx`OR array_remove(ARRAY[r.note_type_id], NULL) <> ARRAY(
                SELECT n.note_type_id FROM observation_note n WHERE n.observation_id = o.id
              )`
            : tx``
        }
      FROM upload_row r
      JOIN observation o
        ON o.area_id = r.area_id
        AND o.from_date = r.from_date
        AND o.to_date = r.to_date
        AND o.dimension_key = r.dimension_key
      WHERE ${isPublished(tx, batchIds)}`,
  );
}

/** Whether the published rows are for cumulative quarters, which a file has no column to say. */
async function hasCumulativeQuarters(
  tx: TransactionSql,
  indicatorId: string,
  { batchIds }: PublishedData,
): Promise<boolean> {
  const rows = await tx`
    SELECT 1 FROM observation
    WHERE indicator_id = ${indicatorId}
      AND period_type LIKE 'cumulative-quarter-%'
      AND upload_batch_id = ANY(${[...batchIds]}::uuid[])
    LIMIT 1`;
  return rows.length > 0;
}

interface MismatchedRow {
  code: DataTableProblemCode;
  total: string;
  line: number;
  areaCode: string;
  fromDate: string;
  toDate: string;
  sex: string | null;
  age: string | null;
  categoryType: string | null;
  category: string | null;
}

/** The problems whose examples describe the row. The others give its row number in the file. */
const DESCRIBED: readonly DataTableProblemCode[] = [
  'existing_rows',
  'hidden_existing_rows',
  'new_rows',
];

/** A row as the problems page describes it: "E92000001, 2025, Persons, All ages". */
function describeRow(row: MismatchedRow, yearType: PublicYearType | null): string {
  return [
    row.areaCode,
    periodLabel(row, yearType),
    row.sex ?? ALL_SEXES_NAME,
    row.age ?? ALL_AGES_NAME,
    ...(row.category === null ? [] : [`${row.categoryType}: ${row.category}`]),
  ].join(', ');
}

async function yearTypeOf(tx: TransactionSql, versionId: string): Promise<PublicYearType | null> {
  const [version] = await createDbFromTransaction(tx)
    .select({
      yearType: indicatorVersion.yearType,
      yearEndDay: indicatorVersion.yearEndDay,
      yearEndMonth: indicatorVersion.yearEndMonth,
      multipleYearsYearType: indicatorVersion.multipleYearsYearType,
      multipleYearsEndDay: indicatorVersion.multipleYearsEndDay,
      multipleYearsEndMonth: indicatorVersion.multipleYearsEndMonth,
      periodsRolling: indicatorVersion.periodsRolling,
      rollingFrequency: indicatorVersion.rollingFrequency,
    })
    .from(indicatorVersion)
    .where(eq(indicatorVersion.id, versionId));
  return version === undefined ? null : shownYearType(version);
}

/**
 * Where the staged rows don't fit the kinds of update chosen, once `matchPublishedRows` has matched
 * them. Each row has at most one of these problems. A row that changes nothing has none, whatever
 * its change type, unless the publisher chose only to add data.
 */
export async function mismatchedRows(
  tx: TransactionSql,
  draft: { id: string; indicatorId: string },
  published: PublishedData,
  kinds: UpdateKinds,
  signal: AbortSignal,
): Promise<DataTableProblem[]> {
  const changeTypes = changeTypesOf(kinds);
  const isPart = changesPart(kinds);
  const onlyAdds = isPart && changeTypes.length === 0;
  const mayAdd = !isPart || kinds.includes('add');
  const isCumulative =
    isPart && mayAdd && (await hasCumulativeQuarters(tx, draft.indicatorId, published));

  const rows = await cancellable(
    signal,
    tx<MismatchedRow[]>`
      WITH mismatch AS (
        SELECT r.*, CASE
          WHEN m.row_id IS NULL THEN CASE
            WHEN NOT ${mayAdd}::boolean THEN 'new_rows'
            WHEN r.change_type IS NOT NULL THEN 'unmatched_change_types'
            WHEN ${isCumulative}::boolean THEN 'added_cumulative_quarters'
          END
          WHEN ${onlyAdds}::boolean THEN
            CASE WHEN m.is_hidden THEN 'hidden_existing_rows' ELSE 'existing_rows' END
          WHEN m.is_changed THEN CASE
            WHEN r.change_type IS NULL AND ${changeTypes.length > 1}::boolean
              THEN 'missing_change_types'
            WHEN r.change_type IS NOT NULL AND r.change_type <> ALL(${changeTypes}::text[])
              THEN 'change_types_not_chosen'
          END
        END AS code
        FROM upload_row r
        LEFT JOIN upload_match m ON m.row_id = r.id
      ),
      example AS (
        SELECT *, count(*) OVER (PARTITION BY code) AS total,
          row_number() OVER (PARTITION BY code ORDER BY line) AS place
        FROM mismatch
        WHERE code IS NOT NULL
      )
      SELECT e.code, e.total, e.line, a.code AS "areaCode",
        e.from_date::text AS "fromDate", e.to_date::text AS "toDate",
        sex.name AS sex, age.name AS age, category.name AS category, type.name AS "categoryType"
      FROM example e
      JOIN area a ON a.id = e.area_id
      LEFT JOIN dimension_value sex ON sex.id = e.sex_id
      LEFT JOIN dimension_value age ON age.id = e.age_id
      LEFT JOIN dimension_value category ON category.id = e.category_id
      LEFT JOIN dimension_type type ON type.id = category.dimension_type_id
      WHERE e.place <= ${DATA_TABLE_PROBLEM_ITEMS}
      ORDER BY e.line`,
  );
  if (rows.length === 0) return [];

  const yearType = await yearTypeOf(tx, draft.id);
  return DATA_TABLE_PROBLEM_CODES.flatMap((code) => {
    const examples = rows.filter((row) => row.code === code);
    const [first] = examples;
    if (first === undefined) return [];
    const items = examples.map((row) =>
      DESCRIBED.includes(code) ? describeRow(row, yearType) : String(row.line),
    );
    return [{ code, items, count: Number(first.total) }];
  });
}

/** Counts what the staged rows change, once `matchPublishedRows` has matched them. */
export async function countChanges(
  tx: TransactionSql,
  published: PublishedData,
  kinds: readonly DataUpdateKind[],
  signal: AbortSignal,
): Promise<UpdateCounts> {
  const [counts] = await cancellable(
    signal,
    tx<{ added: string; matched: string; changed: string; corrected: string }[]>`
      SELECT count(*) FILTER (WHERE m.row_id IS NULL) AS added,
        count(m.row_id) AS matched,
        count(*) FILTER (WHERE m.is_changed) AS changed,
        count(*) FILTER (WHERE m.is_changed AND ${appliedChangeType(tx, kinds)} = 'corrected')
          AS corrected
      FROM upload_row r
      LEFT JOIN upload_match m ON m.row_id = r.id`,
  );
  const added = Number(counts?.added);
  const changed = Number(counts?.changed);

  if (changesPart(kinds)) {
    const corrected = Number(counts?.corrected);
    return {
      addedCount: added,
      revisedCount: changed - corrected,
      correctedCount: corrected,
      replacedCount: 0,
      removedCount: 0,
    };
  }

  const [all] = await cancellable(
    signal,
    tx<{ total: string }[]>`
      SELECT count(*) AS total FROM observation o WHERE ${isPublished(tx, published.batchIds)}`,
  );
  return {
    addedCount: added,
    revisedCount: 0,
    correctedCount: 0,
    replacedCount: changed,
    removedCount: Number(all?.total) - Number(counts?.matched),
  };
}

/**
 * The change type of the staged row `r`: the file's, or the one the publisher chose when they chose
 * only one. `mismatchedRows` refuses a file where the two disagree or neither says.
 */
function appliedChangeType(tx: TransactionSql, kinds: UpdateKinds) {
  const changeTypes = changeTypesOf(kinds);
  const only = changeTypes.length === 1 ? (changeTypes[0] ?? null) : null;
  return tx`coalesce(r.change_type, ${only}::text)`;
}

/** Takes the rows that change nothing out of the staged rows, so that they are not loaded. */
export async function removeUnchangedRows(tx: TransactionSql, signal: AbortSignal): Promise<void> {
  await cancellable(
    signal,
    tx`DELETE FROM upload_row r USING upload_match m WHERE m.row_id = r.id AND NOT m.is_changed`,
  );
}

/** Records the published rows that the batch's rows replace, with why each was changed. */
export async function recordReplacedRows(
  tx: TransactionSql,
  batchId: string,
  kinds: UpdateKinds,
  signal: AbortSignal,
): Promise<void> {
  await cancellable(
    signal,
    tx`
      INSERT INTO observation_superseded (observation_id, superseded_by, change_type)
      SELECT m.observation_id, ${batchId}, ${appliedChangeType(tx, kinds)}
      FROM upload_match m
      JOIN upload_row r ON r.id = m.row_id`,
  );
}
