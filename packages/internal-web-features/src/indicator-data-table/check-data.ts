import {
  ALL_AGES_NAME,
  ALL_SEXES_NAME,
  type CheckColumnKey,
  checkColumnKeys,
  type DataTableChanges,
  type DataTableCheck,
  type DataTableColumn,
  type DataTableFilter,
  type DataTableRow,
} from '@fphd/internal-api-features/contract';
import type { DataUpdateKind } from '@fphd/utils/data-update';
import { periodLabel } from '@fphd/utils/period-label';

type CheckedTable = NonNullable<DataTableCheck['dataTable']>;
type YearType = CheckedTable['yearType'];

/** A column in the check page's table. */
export interface CheckColumn {
  key: CheckColumnKey;
  heading: string;
  cell: (row: DataTableRow, yearType: YearType) => string;
}

/** Numbers as they were loaded, without separators or rounding. */
function number(value: number | null): string {
  return value === null ? '' : String(value);
}

const COLUMNS: Record<CheckColumnKey, Omit<CheckColumn, 'key'>> = {
  count: { heading: 'Count', cell: (row) => number(row.count) },
  numerator: { heading: 'Numerator', cell: (row) => number(row.numerator) },
  denominator: { heading: 'Denominator', cell: (row) => number(row.denominator) },
  value: { heading: 'Value', cell: (row) => number(row.value) },
  lowerCi95: { heading: 'Lower CI 95.0 limit', cell: (row) => number(row.lowerCi95) },
  upperCi95: { heading: 'Upper CI 95.0 limit', cell: (row) => number(row.upperCi95) },
  lowerCi998: { heading: 'Lower CI 99.8 limit', cell: (row) => number(row.lowerCi998) },
  upperCi998: { heading: 'Upper CI 99.8 limit', cell: (row) => number(row.upperCi998) },
  period: { heading: 'Period', cell: (row, yearType) => periodLabel(row, yearType) },
  areaCode: { heading: 'Area code', cell: (row) => row.areaCode },
  // A total is stored without the sex or age, so its empty cell shows the name a file gives it.
  sex: { heading: 'Sex', cell: (row) => row.sex ?? ALL_SEXES_NAME },
  age: { heading: 'Age', cell: (row) => row.age ?? ALL_AGES_NAME },
  categoryType: { heading: 'Category type', cell: (row) => row.categoryType ?? '' },
  category: { heading: 'Category', cell: (row) => row.category ?? '' },
  valueNote: { heading: 'Value note', cell: (row) => row.valueNotes.join('; ') },
};

/** The check page's columns for the columns a file included, in display order. */
export function checkColumns(fileColumns: readonly DataTableColumn[]): CheckColumn[] {
  return checkColumnKeys(fileColumns).map((key) => ({ key, ...COLUMNS[key] }));
}

/** A selected value with the column it is in: "2025 (Period)". */
export function filterLabel({ column, label }: DataTableFilter): string {
  return `${label} (${COLUMNS[column].heading})`;
}

const count = new Intl.NumberFormat('en-GB');

function rows(n: number): string {
  return `${count.format(n)} ${n === 1 ? 'row' : 'rows'}`;
}

/** True when the data table is an update's, whose publisher first says what kind of update it is. */
export function isUpdateTable({
  isPublishedData,
  replacesPublished,
  changes,
}: CheckedTable): boolean {
  return isPublishedData || replacesPublished || changes !== null;
}

/**
 * The sentence above the table saying how many rows it has. An upload that changes part of the live
 * data keeps only the rows that are new or changed.
 */
export function uploadSummary({ rowCount, isPublishedData, changes }: CheckedTable): string {
  if (isPublishedData) return `The live indicator contains ${rows(rowCount)}`;
  return changes === null || changes.kinds.includes('replace')
    ? `Your upload contains ${rows(rowCount)}`
    : `Your upload contains ${count.format(rowCount)} new or changed ${rowCount === 1 ? 'row' : 'rows'}`;
}

/** Which rows this page shows, out of those that match the filters. */
export function rowsShowing({
  page,
  rowsPerPage,
  matchingRowCount,
  filters,
}: CheckedTable): string {
  if (matchingRowCount === 0 && filters.length > 0) return 'No rows match these filters';
  const first = (page - 1) * rowsPerPage + 1;
  const last = Math.min(page * rowsPerPage, matchingRowCount);
  return `Showing ${count.format(first)} to ${count.format(last)} of ${rows(matchingRowCount)}`;
}

/** One count in the summary above an update's data table. */
export interface DataChange {
  label: string;
  count: string;
}

/** The kinds of update that change part of the data, each with its count and the count's label. */
const PART_COUNTS = [
  { kind: 'add', count: 'added', label: 'Number of new data values added' },
  { kind: 'revise', count: 'revised', label: 'Number of revised data values' },
  { kind: 'correct', count: 'corrected', label: 'Number of corrected data values' },
] as const satisfies { kind: DataUpdateKind; count: keyof DataTableChanges; label: string }[];

/** The counts of an upload that replaces all the data. */
const REPLACE_COUNTS = [
  { count: 'replaced', label: 'Number of data values replaced' },
  { count: 'added', label: 'Number of new data values added' },
  { count: 'removed', label: 'Number of data values removed' },
] as const satisfies { count: keyof DataTableChanges; label: string }[];

/**
 * The counts above the table on an update: what its upload does to the live indicator's data values,
 * for each kind of update chosen. An upload loaded before these were counted replaces them all with
 * the values it holds. There are none for a new indicator, or for an upload that changes nothing.
 */
export function dataChanges({ rowCount, replacesPublished, changes }: CheckedTable): DataChange[] {
  if (!replacesPublished) return [];
  if (changes === null) {
    return [{ label: 'Number of data values replaced', count: count.format(rowCount) }];
  }

  const shown = changes.kinds.includes('replace')
    ? REPLACE_COUNTS
    : PART_COUNTS.filter(({ kind }) => changes.kinds.includes(kind));
  return shown.map((each) => ({ label: each.label, count: count.format(changes[each.count]) }));
}

/** True when an update's upload holds nothing that the live indicator's data does not. */
export function changesNothing({ replacesPublished, changes }: CheckedTable): boolean {
  return changes !== null && !replacesPublished;
}

/** Says how many of an update's new and changed rows the public won't see, or null for none. */
export function hiddenChanges({ changes }: CheckedTable): string | null {
  const hidden = changes?.hidden ?? 0;
  if (hidden === 0) return null;
  const counted =
    hidden === 1
      ? '1 new or changed data value is'
      : `${count.format(hidden)} new or changed data values are`;
  return `${counted} from before the date the indicator shows data from, so the public will not see ${hidden === 1 ? 'it' : 'them'}.`;
}
