import { z } from '@fphd/config/zod';
import { DATA_UPDATE_KINDS } from '@fphd/utils/data-update';

/** The largest data table accepted, in decimal megabytes as the platform's upload limit is set. */
export const DATA_TABLE_MAX_BYTES = 100_000_000;

/**
 * The kinds of update chosen for a live indicator's data, in the query string because the request
 * body is the file: `updateKind` once for each kind. `replace` can't be chosen with another. An
 * update needs at least one, and an indicator that has never been published needs none.
 */
export const dataUploadQuerySchema = z.object({
  updateKind: z
    .union([z.string(), z.array(z.string())])
    .default([])
    .transform((kinds) => [...new Set([kinds].flat())])
    .pipe(z.array(z.enum(DATA_UPDATE_KINDS)))
    .refine((kinds) => !kinds.includes('replace') || kinds.length === 1),
});

/** The form field the data table is sent in. */
export const dataUploadFieldSchema = z.enum(['dataTable']);

export const DATA_TABLE_MESSAGES = {
  missing: 'Select a data table',
  notCsv: 'The selected file must be a CSV',
  empty: 'The selected file is empty',
  tooLarge: 'The selected file must be smaller than 100MB',
} as const;

export type DataTableMessage = (typeof DATA_TABLE_MESSAGES)[keyof typeof DATA_TABLE_MESSAGES];

/** Why the form refuses a file by its name: none at all, or not a CSV. */
export function dataTableNameRefusal(name: string | undefined): DataTableMessage | undefined {
  if (!name) return DATA_TABLE_MESSAGES.missing;
  return /\.csv$/i.test(name) ? undefined : DATA_TABLE_MESSAGES.notCsv;
}

/**
 * Why the form refuses a chosen file outright, or undefined when it may be sent to be checked.
 * The browser knows the size up front; the API, reading a stream, checks it as the file arrives.
 */
export function dataTableFileRefusal(file: {
  name: string;
  size: number;
}): DataTableMessage | undefined {
  const nameRefusal = dataTableNameRefusal(file.name);
  if (nameRefusal !== undefined) return nameRefusal;
  if (file.size === 0) return DATA_TABLE_MESSAGES.empty;
  return file.size > DATA_TABLE_MAX_BYTES ? DATA_TABLE_MESSAGES.tooLarge : undefined;
}

/** What can be wrong with a data table's content, in the order the problems page lists them. */
export const DATA_TABLE_PROBLEM_CODES = [
  'unreadable',
  'missing_column',
  'unrecognised_columns',
  'repeated_columns',
  'unpaired_category',
  'no_rows',
  'wrong_cell_count',
  'missing_cells',
  'unmatched_area_codes',
  'invalid_periods',
  'unmatched_sexes',
  'unmatched_ages',
  'unmatched_categories',
  'unmatched_value_notes',
  'ambiguous_names',
  'unrecognised_change_types',
  'invalid_numbers',
  'duplicate_rows',
  'existing_rows',
  'hidden_existing_rows',
  'new_rows',
  'added_cumulative_quarters',
  'missing_change_types',
  'change_types_not_chosen',
  'unmatched_change_types',
] as const;

export const dataTableProblemCodeSchema = z.enum(DATA_TABLE_PROBLEM_CODES);

/** The most examples a problem carries; its count says how many there are in all. */
export const DATA_TABLE_PROBLEM_ITEMS = 10;

/**
 * One problem with the examples found: row numbers for the row problems, column headings for the
 * column problems, and the values themselves where they match no reference data. The rows that the
 * indicator has or lacks are described instead: "E92000001, 2025, Persons, All ages".
 */
export const dataTableProblemSchema = z.object({
  code: dataTableProblemCodeSchema,
  items: z.array(z.string()).max(DATA_TABLE_PROBLEM_ITEMS),
  count: z.number().int().min(0),
});

/** The batch a data table was loaded into, and how many rows it holds. */
export const dataUploadCreatedSchema = z.object({
  id: z.uuid(),
  rowCount: z.number().int().min(0),
});

/**
 * The 400, 409 and 422 answers: a file the form refuses outright names the field, a file whose
 * content was refused names the batch keeping it and its problems, and a draft locked for review
 * takes no file. `invalid_update_kind` answers an update sent without a kind, kinds that can't be
 * chosen together, and any but `replace` for an indicator that has never been published.
 */
export const dataUploadErrorSchema = z.discriminatedUnion('error', [
  z.object({ error: z.literal('invalid_id') }),
  z.object({ error: z.literal('invalid_update_kind') }),
  z.object({ error: z.literal('locked') }),
  z.object({
    error: z.literal('validation_failed'),
    fieldErrors: z.partialRecord(dataUploadFieldSchema, z.string()),
  }),
  z.object({
    error: z.literal('invalid_data_table'),
    id: z.uuid(),
    problems: z.array(dataTableProblemSchema).min(1),
  }),
]);

/** The draft's most recent upload, which the problems page shows while it is a failed one. */
export const dataUploadLatestSchema = z.object({
  latestUpload: z
    .object({
      id: z.uuid(),
      status: z.enum(['processed', 'failed']),
      originalFilename: z.string(),
      uploadedAt: z.iso.datetime(),
      /** The kinds of update chosen for it, null for an indicator never published. */
      updateKinds: z.array(z.enum(DATA_UPDATE_KINDS)).nullable(),
      problems: z.array(dataTableProblemSchema),
    })
    .nullable(),
});

export type DataUploadField = z.infer<typeof dataUploadFieldSchema>;
export type DataTableProblemCode = z.infer<typeof dataTableProblemCodeSchema>;
export type DataTableProblem = z.infer<typeof dataTableProblemSchema>;
export type DataUploadCreated = z.infer<typeof dataUploadCreatedSchema>;
export type DataUploadError = z.infer<typeof dataUploadErrorSchema>;
export type DataUploadLatest = z.infer<typeof dataUploadLatestSchema>;
