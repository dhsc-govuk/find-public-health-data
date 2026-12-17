import { z } from '@fphd/config/zod';

/**
 * The reference data a data table's names and codes are matched to, as lists a publisher can
 * download. Each list's columns are named as the data table's own, so a publisher can copy a row
 * across. Areas are the current ones only, as the upload refuses any other code.
 */
export const DATA_TABLE_REFERENCE_COLUMNS = {
  sexes: ['sex'],
  ages: ['age'],
  categories: ['category_type', 'category'],
  'value-notes': ['value_note'],
  areas: ['area_code', 'area_name', 'area_type'],
} as const;

export type DataTableReferenceList = keyof typeof DATA_TABLE_REFERENCE_COLUMNS;

export const DATA_TABLE_REFERENCE_LISTS = Object.keys(
  DATA_TABLE_REFERENCE_COLUMNS,
) as DataTableReferenceList[];

/** A list's rows, each holding its columns' values in the order the list names them. */
export const dataTableReferenceRowsSchema = z.array(z.array(z.string()));

export type DataTableReferenceRows = z.infer<typeof dataTableReferenceRowsSchema>;
