import {
  ALL_AGES_NAME,
  ALL_SEXES_NAME,
  DATA_TABLE_REFERENCE_COLUMNS,
  type DataTableReferenceList,
  type DataTableReferenceRows,
  nameKey,
} from '@fphd/internal-api-features/contract';

// Numbers in names sort by value, so "5-9 yrs" comes before "10-14 yrs".
const { compare } = new Intl.Collator('en-GB', { numeric: true });

function byColumns(columns: readonly number[]) {
  return (a: readonly string[], b: readonly string[]) => {
    for (const column of columns) {
      const order = compare(a[column] ?? '', b[column] ?? '');
      if (order !== 0) return order;
    }
    return 0;
  };
}

/** The name a data table uses for a total, which is not a reference data record of its own. */
const TOTALS: Partial<Record<DataTableReferenceList, { name: string; note: string }>> = {
  sexes: {
    name: ALL_SEXES_NAME,
    note: 'The total for all sexes. An empty cell means the same.',
  },
  ages: { name: ALL_AGES_NAME, note: 'The total for all ages. An empty cell means the same.' },
};

/** Areas by type then code; every other list by each of its columns in turn. */
const SORT_COLUMNS: Record<DataTableReferenceList, readonly number[]> = {
  sexes: [0],
  ages: [0],
  categories: [0, 1],
  'value-notes': [0],
  areas: [2, 0],
};

/** The rows of a reference data download: its headings, any total, then the list in order. */
export function referenceDataTable(
  list: DataTableReferenceList,
  rows: DataTableReferenceRows,
): string[][] {
  const sorted = rows.toSorted(byColumns(SORT_COLUMNS[list]));
  const total = TOTALS[list];
  const columns: string[] = [...DATA_TABLE_REFERENCE_COLUMNS[list]];

  if (total === undefined) return [columns, ...sorted];

  // The reference data can hold the total's name as a value too, which the upload never matches,
  // as it reads that name as the total first. It is listed once, as the total. Names are compared
  // by the upload's own name key, so the download leaves out exactly what the upload reads as it.
  const totalKey = nameKey(total.name);
  const isTotal = ([name = '']: readonly string[]) => nameKey(name) === totalKey;

  return [
    [...columns, 'notes'],
    [total.name, total.note],
    ...sorted.filter((row) => !isTotal(row)).map((row) => [...row, '']),
  ];
}
