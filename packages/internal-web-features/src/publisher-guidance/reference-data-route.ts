import {
  DATA_TABLE_REFERENCE_LISTS,
  type DataTableReferenceList,
  type DataTableReferenceRows,
  dataTableReferenceRowsSchema,
} from '@fphd/internal-api-features/contract';
import { isOneOf } from '@fphd/utils/is-one-of';
import { apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { notFound } from '@fphd/web-server/not-found';
import { stringify } from 'csv-stringify/sync';
import type { LoaderFunctionArgs } from 'react-router';

import { referenceDataTable } from './reference-data.ts';

/**
 * A reference data download, for Excel as much as anything else. Formulas are not escaped, as the
 * escaping would change a name, and a publisher copies the names into a data table exactly.
 */
export function referenceDataCsv(list: DataTableReferenceList, rows: DataTableReferenceRows) {
  return stringify(referenceDataTable(list, rows), { bom: true, record_delimiter: '\r\n' });
}

/** One list of the reference data a data table must match, as a CSV download. */
export async function loader({ context, params }: LoaderFunctionArgs) {
  const { list } = params;
  if (!isOneOf(DATA_TABLE_REFERENCE_LISTS, list)) {
    throw notFound();
  }

  const rows = await context
    .get(apiContext)
    .get(apiPath`/api/internal/data-table-reference/${list}`, dataTableReferenceRowsSchema);

  return new Response(referenceDataCsv(list, rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${list}.csv"`,
    },
  });
}
