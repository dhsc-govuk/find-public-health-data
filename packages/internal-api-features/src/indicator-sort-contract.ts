import { z } from '@fphd/config/zod';

/** The columns every dashboard list can be sorted by, under the names the sort parameters use. */
export const INDICATOR_SORT_COLUMNS = [
  'name',
  'team',
  'creator',
  'edited',
  'editor',
  'pubdate',
  'status',
  'pubstatus',
] as const;

/** The columns of a list that shows each indicator's reviewers, which can also sort by them. */
export const ASSIGNED_INDICATOR_SORT_COLUMNS = [...INDICATOR_SORT_COLUMNS, 'reviewer'] as const;

export type IndicatorSortColumn = (typeof ASSIGNED_INDICATOR_SORT_COLUMNS)[number];

/** The column a list is sorted by, and which way. */
export interface IndicatorSort {
  column: IndicatorSortColumn;
  descending: boolean;
}

const DESCENDING_SUFFIX = '_desc';

/** A sort as its parameter sends it: the column's name, followed by `_desc` for descending. */
export function indicatorSortValue({ column, descending }: IndicatorSort): string {
  return descending ? `${column}${DESCENDING_SUFFIX}` : column;
}

/**
 * A sort parameter's value, read back into its column and direction. A column the list doesn't
 * show is refused like an unknown one.
 */
function sortSchemaOf(columns: readonly IndicatorSortColumn[]) {
  return z.string().transform((value, context): IndicatorSort => {
    const descending = value.endsWith(DESCENDING_SUFFIX);
    const name = descending ? value.slice(0, -DESCENDING_SUFFIX.length) : value;
    const column = columns.find((candidate) => candidate === name);

    if (column === undefined) {
      context.addIssue({ code: 'custom', message: 'Unknown sort' });
      return z.NEVER;
    }

    return { column, descending };
  });
}

/** The sort of a list without reviewers. */
export const indicatorSortSchema = sortSchemaOf(INDICATOR_SORT_COLUMNS);

/** The sort of a list that shows each indicator's reviewers. */
export const assignedIndicatorSortSchema = sortSchemaOf(ASSIGNED_INDICATOR_SORT_COLUMNS);

/** A list's sort; absent means the list's own order. */
export const indicatorSortQuerySchema = z.object({ sort: indicatorSortSchema.optional() });

/** The sort of an IMRG reviewer's list, which shows the reviewers. */
export const assignedIndicatorSortQuerySchema = z.object({
  sort: assignedIndicatorSortSchema.optional(),
});

/** The sorts of an IMRG manager's two lists, which sort apart from each other. */
export const indicatorsUnderReviewSortQuerySchema = z.object({
  unassigned_sort: indicatorSortSchema.optional(),
  assigned_sort: assignedIndicatorSortSchema.optional(),
});
