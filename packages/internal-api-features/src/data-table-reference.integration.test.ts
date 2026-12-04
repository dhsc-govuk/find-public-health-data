import { Readable } from 'node:stream';
import { createTestDb } from '@fphd/db/testing';
import { afterAll, describe, expect, it } from 'vitest';

import { readDataTable } from './data-table.ts';
import {
  DATA_TABLE_REFERENCE_COLUMNS,
  DATA_TABLE_REFERENCE_LISTS,
  type DataTableReferenceList,
} from './data-table-reference-contract.ts';
import { listDataTableReferenceData, loadDataTableReferences } from './data-upload-repository.ts';

const testDb = await createTestDb({ template: 'core' });

afterAll(async () => {
  await testDb.drop();
});

const quoted = (cell: string) => `"${cell.replaceAll('"', '""')}"`;

/** A data table with one row for each row of the list, using the list's own columns. */
function dataTableOf(list: DataTableReferenceList, rows: string[][]): Readable {
  // A list's columns other than the data table's own, such as an area's name, are left out.
  const columns = DATA_TABLE_REFERENCE_COLUMNS[list].map((column, index) => ({ column, index }));
  const used = columns.filter(({ column }) => column !== 'area_name' && column !== 'area_type');
  const fixed = list === 'areas' ? [] : ['area_code'];
  const header = [
    ...fixed,
    'period_start',
    'period_end',
    'value',
    ...used.map(({ column }) => column),
  ];
  const lines = rows.map((row) =>
    [
      ...(list === 'areas' ? [] : ['E92000001']),
      '2020-01-01',
      '2020-12-31',
      '1',
      ...used.map(({ index }) => row[index] ?? ''),
    ]
      .map(quoted)
      .join(','),
  );

  return Readable.from([[header.join(','), ...lines].join('\n')]);
}

describe('listDataTableReferenceData', () => {
  it.each(DATA_TABLE_REFERENCE_LISTS)(
    'lists %s that a data table upload matches, every one of them',
    async (list) => {
      const rows = await listDataTableReferenceData(testDb.db, list);
      const references = await loadDataTableReferences(testDb.db);
      const findings = [];
      let readable = 0;

      for await (const event of readDataTable(dataTableOf(list, rows), references)) {
        if (event.kind === 'finding') findings.push(event.finding);
        else if (event.kind === 'row') readable += 1;
      }

      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.length === DATA_TABLE_REFERENCE_COLUMNS[list].length)).toBe(
        true,
      );
      expect(findings).toEqual([]);
      expect(readable).toBe(rows.length);
    },
  );

  // The downloads are not formula-escaped, as escaping would change names a publisher must copy
  // exactly. That is safe only while no name starts with a character a spreadsheet reads as a formula.
  it.each(DATA_TABLE_REFERENCE_LISTS)(
    'lists no %s that a spreadsheet would read as a formula',
    async (list) => {
      const rows = await listDataTableReferenceData(testDb.db, list);

      expect(rows.flat().filter((cell) => /^[=+\-@\t\r]/.test(cell))).toEqual([]);
    },
  );

  it('lists only current areas', async () => {
    const rows = await listDataTableReferenceData(testDb.db, 'areas');
    const references = await loadDataTableReferences(testDb.db);

    expect(new Set(rows.map(([code]) => code))).toEqual(new Set(references.areaIds.keys()));
  });
});
