import { describe, expect, it } from 'vitest';

import { referenceDataTable } from './reference-data.ts';
import { referenceDataCsv } from './reference-data-route.ts';

describe('referenceDataTable', () => {
  it('heads the list with its data table columns, then lists it in order', () => {
    expect(
      referenceDataTable('categories', [
        ['Ethnic groups [18]', 'White'],
        ['Ethnic groups [4]', 'White'],
        ['Ethnic groups [4]', 'Asian'],
      ]),
    ).toEqual([
      ['category_type', 'category'],
      ['Ethnic groups [4]', 'Asian'],
      ['Ethnic groups [4]', 'White'],
      ['Ethnic groups [18]', 'White'],
    ]);
  });

  it('puts the total first for ages, with a note, and sorts ages by their numbers', () => {
    expect(referenceDataTable('ages', [['10-14 yrs'], ['5-9 yrs'], ['0 yrs']])).toEqual([
      ['age', 'notes'],
      ['All ages', 'The total for all ages. An empty cell means the same.'],
      ['0 yrs', ''],
      ['5-9 yrs', ''],
      ['10-14 yrs', ''],
    ]);
  });

  it('lists the total once, when the reference data holds its name as a value too', () => {
    expect(referenceDataTable('ages', [['All ages'], ['5-9 yrs']])).toEqual([
      ['age', 'notes'],
      ['All ages', 'The total for all ages. An empty cell means the same.'],
      ['5-9 yrs', ''],
    ]);
  });

  it('lists the total once when the value differs from it only in spacing and capitals', () => {
    expect(referenceDataTable('ages', [[' all\u00a0 AGES '], ['5-9 yrs']])).toEqual([
      ['age', 'notes'],
      ['All ages', 'The total for all ages. An empty cell means the same.'],
      ['5-9 yrs', ''],
    ]);
  });

  it('puts the total first for sexes, as Persons', () => {
    expect(referenceDataTable('sexes', [['Male'], ['Female']])).toEqual([
      ['sex', 'notes'],
      ['Persons', 'The total for all sexes. An empty cell means the same.'],
      ['Female', ''],
      ['Male', ''],
    ]);
  });

  it('sorts areas by area type, then code', () => {
    expect(
      referenceDataTable('areas', [
        ['E08000035', 'Leeds', 'Metropolitan districts'],
        ['E06000001', 'Hartlepool', 'Unitary authorities'],
        ['E08000025', 'Birmingham', 'Metropolitan districts'],
      ]),
    ).toEqual([
      ['area_code', 'area_name', 'area_type'],
      ['E08000025', 'Birmingham', 'Metropolitan districts'],
      ['E08000035', 'Leeds', 'Metropolitan districts'],
      ['E06000001', 'Hartlepool', 'Unitary authorities'],
    ]);
  });
});

describe('referenceDataCsv', () => {
  it('writes a CSV for Excel that keeps every name exactly, a leading minus included', () => {
    const csv = referenceDataCsv('value-notes', [['-1 means not applicable, "quoted"']]);

    expect(csv).toBe('﻿value_note\r\n"-1 means not applicable, ""quoted"""\r\n');
  });
});
