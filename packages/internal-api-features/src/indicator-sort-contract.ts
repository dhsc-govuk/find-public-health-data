import { z } from '@fphd/config/zod';

/** The dashboard columns a list can be sorted by, under the names the sort parameters use. */
export const INDICATOR_SORT_COLUMNS = [
  'name',
  'team',
  'creator',
  'edited',
  'editor',
  'pubdate',
  'status',
  'pubstatus',
  'reviewer',
] as const;

export type IndicatorSortColumn = (typeof INDICATOR_SORT_COLUMNS)[number];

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

/** A sort parameter's value, read back into its column and direction. */
export const indicatorSortSchema = z.string().transform((value, context): IndicatorSort => {
  const descending = value.endsWith(DESCENDING_SUFFIX);
  const name = descending ? value.slice(0, -DESCENDING_SUFFIX.length) : value;
  const column = INDICATOR_SORT_COLUMNS.find((candidate) => candidate === name);

  if (column === undefined) {
    context.addIssue({ code: 'custom', message: 'Unknown sort' });
    return z.NEVER;
  }

  return { column, descending };
});

/** A list's sort; absent means the list's own order. */
export const indicatorSortQuerySchema = z.object({ sort: indicatorSortSchema.optional() });

/** The sorts of an IMRG manager's two lists, which sort apart from each other. */
export const indicatorsUnderReviewSortQuerySchema = z.object({
  unassigned_sort: indicatorSortSchema.optional(),
  assigned_sort: indicatorSortSchema.optional(),
});
