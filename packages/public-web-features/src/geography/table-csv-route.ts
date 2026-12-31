import { areaLookupListSchema } from '@fphd/public-api-features/contract';
import { apiContext } from '@fphd/web-server/api-context';
import { pageSearch } from '@fphd/web-server/page-url';
import { type LoaderFunctionArgs, redirect } from 'react-router';
import { topicColumns } from '../topic/data.ts';
import { dataCsv } from '../topic/table-csv-route.ts';
import { loadData } from './data-loader.ts';
import { describeArea } from './detail-loader.ts';
import { geographyHref } from './links.ts';

export async function loader(args: LoaderFunctionArgs) {
  const code = args.params.code?.toUpperCase();
  if (!code || !/^E\d{8}$/.test(code)) throw new Response('Not Found', { status: 404 });
  const api = args.context.get(apiContext);
  const url = new URL(args.request.url);
  const [area] = await api.get(`/api/areas/lookup?areaCode=${code}`, areaLookupListSchema);
  const described = area && describeArea(area, url.searchParams.get('tier'));
  if (!described || area.code !== code) throw new Response('Not Found', { status: 404 });
  if (code !== args.params.code)
    throw redirect(`${geographyHref(code)}/table.csv${pageSearch(url)}`, 301);
  const columns = topicColumns(url.searchParams);
  const withRanges = columns.includes('minmax') || columns.includes('percentiles');
  const { table } = await loadData(args, area, described.council, url, undefined, withRanges);
  return new Response(dataCsv(table, url.searchParams, 'geography'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${code}-data.csv"`,
    },
  });
}
