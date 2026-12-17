import { describe, expect, it } from 'vitest';

import {
  ASSIGNED_INDICATOR_SORT_COLUMNS,
  assignedIndicatorSortSchema,
  INDICATOR_SORT_COLUMNS,
  indicatorSortSchema,
  indicatorSortValue,
} from './indicator-sort-contract.ts';

describe('indicatorSortSchema', () => {
  it('reads a column on its own as ascending', () => {
    expect(indicatorSortSchema.parse('pubdate')).toEqual({ column: 'pubdate', descending: false });
  });

  it('reads a column followed by _desc as descending', () => {
    expect(indicatorSortSchema.parse('team_desc')).toEqual({ column: 'team', descending: true });
  });

  it.each(['', 'colour', 'name_asc', 'Name', '_desc', 'name_desc_desc'])('rejects %j', (value) => {
    expect(indicatorSortSchema.safeParse(value).success).toBe(false);
  });

  it.each(
    INDICATOR_SORT_COLUMNS.flatMap((column) =>
      [false, true].map((descending) => ({ column, descending })),
    ),
  )('reads back the value written for $column, descending $descending', (sort) => {
    expect(indicatorSortSchema.parse(indicatorSortValue(sort))).toEqual(sort);
  });
});

describe('assignedIndicatorSortSchema', () => {
  it('reads the reviewers, which only a list that shows them sorts by', () => {
    expect(assignedIndicatorSortSchema.parse('reviewer_desc')).toEqual({
      column: 'reviewer',
      descending: true,
    });
    expect(indicatorSortSchema.safeParse('reviewer').success).toBe(false);
  });

  it.each(
    ASSIGNED_INDICATOR_SORT_COLUMNS.flatMap((column) =>
      [false, true].map((descending) => ({ column, descending })),
    ),
  )('reads back the value written for $column, descending $descending', (sort) => {
    expect(assignedIndicatorSortSchema.parse(indicatorSortValue(sort))).toEqual(sort);
  });
});
