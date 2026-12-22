import { z } from '@fphd/config/zod';
import { DATA_UPDATE_KINDS } from '@fphd/utils/data-update';
import { PUBLIC_YEAR_TYPES } from '@fphd/utils/period-type';

import { DATA_TABLE_COLUMNS } from './data-table-columns.ts';
import {
  dataTableFilterIdsSchema,
  dataTableFilterSchema,
  MAX_DATA_TABLE_FILTERS,
} from './data-table-filter-contract.ts';

export type { DataTableColumn } from './data-table-columns.ts';

/** The numbers of rows a page of the data table can show; the first is the default. */
export const DATA_TABLE_ROWS_PER_PAGE = ['10', '25', '50'] as const;

/**
 * Read from the query string, so every value arrives as text. Defaults to page 1, 10 rows and no
 * filters. `f` is repeated for each filter. Filters after the most allowed are left out, and
 * `filtersLimited` says if any were.
 */
export const dataTablePageQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).default(1),
    rowsPerPage: z.enum(DATA_TABLE_ROWS_PER_PAGE).default('10').transform(Number),
    f: dataTableFilterIdsSchema,
  })
  .transform(({ f, ...page }) => ({
    ...page,
    filterIds: f.slice(0, MAX_DATA_TABLE_FILTERS),
    filtersLimited: f.length > MAX_DATA_TABLE_FILTERS,
  }));

const number = z.number().nullable();

/** One uploaded row, with its area, sex, age and category as the codes and names in the file. */
export const dataTableRowSchema = z.object({
  areaCode: z.string(),
  fromDate: z.iso.date(),
  toDate: z.iso.date(),
  /** Together with the area code and dates, identifies the row within its batch. */
  dimensionKey: z.string(),
  value: number,
  count: number,
  numerator: number,
  denominator: number,
  lowerCi95: number,
  upperCi95: number,
  lowerCi998: number,
  upperCi998: number,
  sex: z.string().nullable(),
  age: z.string().nullable(),
  categoryType: z.string().nullable(),
  category: z.string().nullable(),
  valueNotes: z.array(z.string()),
});

/**
 * What an update's upload does to the live indicator's data: the kinds of update the publisher chose,
 * and how many data values it adds, revises, corrects, replaces and removes. `hidden` is how many of
 * the rows an upload adds, revises or corrects are from before the draft's "Show data from" date, so
 * the public won't see them. Null for a new indicator, for an update with no upload of its own, and
 * for an upload loaded before the counts were kept.
 */
export const dataTableChangesSchema = z.object({
  kinds: z.array(z.enum(DATA_UPDATE_KINDS)).min(1),
  added: z.number().int().min(0),
  revised: z.number().int().min(0),
  corrected: z.number().int().min(0),
  replaced: z.number().int().min(0),
  removed: z.number().int().min(0),
  hidden: z.number().int().min(0),
});

/**
 * One page of the draft's uploaded data table, or null if no file has been uploaded yet. It has
 * the columns the file included, the total number of rows, the filters that apply, the number
 * of rows that match them, and the matching rows on this page. A filter whose value isn't in the
 * table is left out. Confirming the table sends back `batchId`. `yearType` is the draft's as the
 * public reads it, rolling where its time periods roll, and is used to label the periods.
 * `isPublishedData` is true on an update with no upload of its own yet, whose data table is still the
 * live indicator's. `isFlagged` is true when a reviewer has also asked for revisions to that data table
 * and the publisher hasn't confirmed it since. `replacesPublished` is true on an update whose own upload changes the live
 * indicator's data values. `changes` says what that upload does.
 */
export const dataTableCheckSchema = z.object({
  dataTable: z
    .object({
      batchId: z.uuid(),
      columns: z.array(z.enum(DATA_TABLE_COLUMNS)),
      rowCount: z.number().int().min(0),
      filters: z.array(dataTableFilterSchema),
      matchingRowCount: z.number().int().min(0),
      yearType: z.object({ value: z.enum(PUBLIC_YEAR_TYPES), label: z.string().min(1) }).nullable(),
      isPublishedData: z.boolean(),
      isFlagged: z.boolean(),
      replacesPublished: z.boolean(),
      changes: dataTableChangesSchema.nullable(),
      page: z.number().int().min(1),
      rowsPerPage: z.number().int().min(1),
      rows: z.array(dataTableRowSchema),
    })
    .nullable(),
});

/** Confirms the batch shown on the check page. Refused if the draft has a newer upload. */
export const dataTableConfirmationSchema = z.object({ batchId: z.uuid() });

export const dataTableConfirmedSchema = z.object({ confirmedAt: z.iso.datetime() });

export const dataTableConfirmationErrorSchema = z.object({
  error: z.enum(['invalid_id', 'validation_failed', 'data_table_changed', 'locked']),
});

export type DataTableChanges = z.infer<typeof dataTableChangesSchema>;
export type DataTableRow = z.infer<typeof dataTableRowSchema>;
/** The parts of the checked table that depend on the page and the filters. */
export type DataTablePage = Pick<
  NonNullable<DataTableCheck['dataTable']>,
  'filters' | 'matchingRowCount' | 'rows'
>;
export type DataTableCheck = z.infer<typeof dataTableCheckSchema>;
export type DataTableConfirmed = z.infer<typeof dataTableConfirmedSchema>;
export type DataTableConfirmationError = z.infer<typeof dataTableConfirmationErrorSchema>;
