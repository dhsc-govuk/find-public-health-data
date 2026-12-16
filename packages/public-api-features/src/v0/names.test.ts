import { describe, expect, it } from 'vitest';

import { snakeCase, snakeKeys } from './names.ts';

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
