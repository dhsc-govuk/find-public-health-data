import { describe, expect, it } from 'vitest';

import { AREA_COLUMNS, AREA_TYPE_COLUMNS } from './areas.ts';
import { DATA_COLUMNS } from './data.ts';
import { INDICATOR_COLUMNS } from './indicators.ts';
import { camelCase, camelKeys, snakeCase, snakeKeys } from './names.ts';

describe('snakeCase', () => {
  it.each([
    ['areaType', 'area_type'],
    ['area.validFrom', 'area.valid_from'],
    ['lowerCi95', 'lower_ci95'],
    ['category1Type', 'category1_type'],
    ['value', 'value'],
  ])('writes %s as %s', (name, snake) => {
    expect(snakeCase(name)).toBe(snake);
  });
});

describe('snakeKeys', () => {
  it('renames the keys of nested objects and arrays, and leaves values alone', () => {
    expect(
      snakeKeys({ shortId: 1, parentTypes: ['regions'], area: { validFrom: 'leaveThis' } }),
    ).toEqual({ short_id: 1, parent_types: ['regions'], area: { valid_from: 'leaveThis' } });
  });
});

describe('camelCase', () => {
  it('reads back every column name the API writes', () => {
    const columns = [...DATA_COLUMNS, ...INDICATOR_COLUMNS, ...AREA_COLUMNS, ...AREA_TYPE_COLUMNS];

    expect(columns.map((column) => camelCase(snakeCase(column)))).toEqual(columns);
  });
});

describe('camelKeys', () => {
  it('undoes snakeKeys', () => {
    const body = { shortId: 1, parentTypes: ['regions'], area: [{ validFrom: 'leave_this' }] };

    expect(camelKeys(snakeKeys(body))).toEqual(body);
  });
});
