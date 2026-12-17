import type { LoaderFunctionArgs } from 'react-router';
import { loadTopicTableCsv } from '../topic/table-csv-route.ts';

export function loader(args: LoaderFunctionArgs) {
  return loadTopicTableCsv(args, 'framework');
}
