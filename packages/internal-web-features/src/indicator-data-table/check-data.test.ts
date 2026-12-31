import { describe, expect, it } from 'vitest';
import { CHANGES, DATA_TABLE, FILTERS, ROW } from './check-data.testing.ts';
import {
  changesNothing,
  checkColumns,
  dataChanges,
  filterLabel,
  hiddenChanges,
  rowsShowing,
  uploadSummary,
} from './check-data.ts';

function cells(row = ROW, columns = DATA_TABLE.columns, yearType = DATA_TABLE.yearType) {
  return Object.fromEntries(
    checkColumns(columns).map(({ heading, cell }) => [heading, cell(row, yearType)]),
  );
}

describe('checkColumns', () => {
  it('shows the columns the file had, the period once for its two dates', () => {
    expect(checkColumns(DATA_TABLE.columns).map(({ heading }) => heading)).toEqual([
      'Value',
      'Lower CI 95.0 limit',
      'Upper CI 95.0 limit',
      'Period',
      'Area code',
      'Sex',
      'Age',
    ]);
  });

  it('shows every column a file can have, in order', () => {
    const columns = checkColumns([
      'value_note',
      'category',
      'category_type',
      'age',
      'sex',
      'upper_ci_998',
      'lower_ci_998',
      'upper_ci_95',
      'lower_ci_95',
      'denominator',
      'numerator',
      'count',
      'value',
      'period_end',
      'period_start',
      'area_code',
    ]);

    expect(columns.map(({ heading }) => heading)).toEqual([
      'Count',
      'Numerator',
      'Denominator',
      'Value',
      'Lower CI 95.0 limit',
      'Upper CI 95.0 limit',
      'Lower CI 99.8 limit',
      'Upper CI 99.8 limit',
      'Period',
      'Area code',
      'Sex',
      'Age',
      'Category type',
      'Category',
      'Value note',
    ]);
  });

  it('shows numbers as loaded, and an empty number as nothing', () => {
    expect(cells({ ...ROW, value: 1500, lowerCi95: 0.000_01, upperCi95: null })).toMatchObject({
      Value: '1500',
      'Lower CI 95.0 limit': '0.00001',
      'Upper CI 95.0 limit': '',
    });
  });

  it("labels the period by its dates and the draft's year type", () => {
    expect(cells().Period).toBe('2019/20');
    expect(cells({ ...ROW, fromDate: '2026-01-01', toDate: '2026-03-31' }).Period).toBe(
      'January to March 2026',
    );
    expect(cells(ROW, DATA_TABLE.columns, { value: 'rolling', label: 'Rolling' }).Period).toBe(
      'April 2019 to March 2020',
    );
  });

  it('shows a total, stored without the sex and age, as Persons and All ages', () => {
    expect(cells({ ...ROW, sex: null, age: null })).toMatchObject({
      Sex: 'Persons',
      Age: 'All ages',
    });
  });

  it('shows a category with its type, and the value notes', () => {
    const columns = ['area_code', 'category_type', 'category', 'value_note'] as const;
    const row = {
      ...ROW,
      categoryType: 'Ethnic groups',
      category: 'White',
      valueNotes: ['Aggregated from values for merged CCGs', 'Value suppressed'],
    };

    expect(cells(row, [...columns])).toMatchObject({
      'Category type': 'Ethnic groups',
      Category: 'White',
      'Value note': 'Aggregated from values for merged CCGs; Value suppressed',
    });
    expect(cells(ROW, [...columns])).toMatchObject({ Category: '', 'Value note': '' });
  });
});

describe('uploadSummary', () => {
  it('counts the rows, with separators', () => {
    expect(uploadSummary(DATA_TABLE)).toBe('Your upload contains 52,365 rows');
    expect(uploadSummary({ ...DATA_TABLE, rowCount: 1 })).toBe('Your upload contains 1 row');
  });
});

describe('rowsShowing', () => {
  it('says which rows the page shows', () => {
    expect(rowsShowing(DATA_TABLE)).toBe('Showing 1 to 10 of 52,365 rows');
    expect(rowsShowing({ ...DATA_TABLE, page: 1048, rowsPerPage: 50 })).toBe(
      'Showing 52,351 to 52,365 of 52,365 rows',
    );
  });

  it('counts only the rows that match the filters', () => {
    expect(rowsShowing({ ...DATA_TABLE, filters: FILTERS, matchingRowCount: 12 })).toBe(
      'Showing 1 to 10 of 12 rows',
    );
  });

  it('says when no rows match the filters', () => {
    expect(rowsShowing({ ...DATA_TABLE, filters: FILTERS, matchingRowCount: 0 })).toBe(
      'No rows match these filters',
    );
  });
});

describe('filterLabel', () => {
  it('names the column a selected value is in', () => {
    expect(FILTERS.map(filterLabel)).toEqual([
      '2019/20 (Period)',
      '2020/21 (Period)',
      'Female (Sex)',
    ]);
  });
});

describe('dataChanges', () => {
  it('counts what each kind of update chosen did, with separators', () => {
    expect(dataChanges({ ...DATA_TABLE, replacesPublished: true, changes: CHANGES })).toEqual([
      { label: 'Number of new data values added', count: '1,234' },
      { label: 'Number of revised data values', count: '5' },
    ]);
    expect(
      dataChanges({
        ...DATA_TABLE,
        replacesPublished: true,
        changes: { ...CHANGES, kinds: ['correct'], added: 0, revised: 0, corrected: 7 },
      }),
    ).toEqual([{ label: 'Number of corrected data values', count: '7' }]);
  });

  it('counts the data values a replacement changes, adds and leaves out', () => {
    expect(
      dataChanges({
        ...DATA_TABLE,
        replacesPublished: true,
        changes: { ...CHANGES, kinds: ['replace'], revised: 0, replaced: 40, removed: 3 },
      }),
    ).toEqual([
      { label: 'Number of data values replaced', count: '40' },
      { label: 'Number of new data values added', count: '1,234' },
      { label: 'Number of data values removed', count: '3' },
    ]);
  });

  it('counts all the data values of an upload loaded without counts as replaced', () => {
    expect(dataChanges({ ...DATA_TABLE, replacesPublished: true })).toEqual([
      { label: 'Number of data values replaced', count: '52,365' },
    ]);
  });

  it('counts nothing for a new indicator or an upload of the same data', () => {
    expect(dataChanges(DATA_TABLE)).toEqual([]);
    expect(dataChanges({ ...DATA_TABLE, changes: { ...CHANGES, added: 0, revised: 0 } })).toEqual(
      [],
    );
  });
});

describe('changesNothing', () => {
  it('is true only for an update whose upload changes no data value', () => {
    expect(changesNothing({ ...DATA_TABLE, changes: CHANGES })).toBe(true);
    expect(changesNothing({ ...DATA_TABLE, changes: CHANGES, replacesPublished: true })).toBe(
      false,
    );
    expect(changesNothing(DATA_TABLE)).toBe(false);
  });
});

describe('hiddenChanges', () => {
  it.each([
    [
      1,
      '1 new or changed data value is from before the date the indicator shows data from, so the public will not see it.',
    ],
    [
      2500,
      '2,500 new or changed data values are from before the date the indicator shows data from, so the public will not see them.',
    ],
    [0, null],
  ])('says how many of %i hidden rows the public will not see', (hidden, message) => {
    expect(hiddenChanges({ ...DATA_TABLE, changes: { ...CHANGES, hidden } })).toBe(message);
  });
});

describe('uploadSummary', () => {
  it('says an upload that changes part of the data keeps only its new and changed rows', () => {
    expect(uploadSummary({ ...DATA_TABLE, rowCount: 1239, changes: CHANGES })).toBe(
      'Your upload contains 1,239 new or changed rows',
    );
    expect(uploadSummary({ ...DATA_TABLE, changes: { ...CHANGES, kinds: ['replace'] } })).toBe(
      'Your upload contains 52,365 rows',
    );
  });
});
