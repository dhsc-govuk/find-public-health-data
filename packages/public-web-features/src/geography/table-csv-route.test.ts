// @vitest-environment jsdom
import {
  MAX_INDICATOR_FILTER_RESULTS,
  MAX_TABLE_INDICATORS_PER_REQUEST,
} from '@fphd/public-api-features/contract';
import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient, type FakeApiStubs } from '@fphd/web-server/testing';
import { type LoaderFunctionArgs, RouterContextProvider } from 'react-router';
import { expect, it } from 'vitest';
import { indicatorDetail, observation } from '../indicator/view.testing.ts';
import { topicAllDataSearch } from '../topic/data.ts';
import { loader } from './table-csv-route.ts';

const area = {
  code: 'E06000052',
  name: 'Cornwall',
  areaType: 'UA unchanged',
  displayGroup: 'Local authorities',
};
function setup(query: string, stubs: FakeApiStubs = {}, code = area.code) {
  const api = createFakeApiClient({
    'GET /api/areas/lookup': [area],
    'GET /api/indicators/facets': {
      topics: [{ slug: 'diabetes', title: 'Diabetes' }],
      classifications: [],
      sources: [],
      valueTypes: [],
      yearTypes: [],
    },
    ...stubs,
  });
  const context = new RouterContextProvider();
  context.set(apiContext, api);
  const request = new Request(`http://localhost/geography/${code}/table.csv?${query}`);
  return {
    api,
    args: {
      context,
      params: { code },
      request,
      url: new URL(request.url),
      pattern: '/geography/:code/table.csv',
    } satisfies LoaderFunctionArgs,
  };
}

it('downloads every filtered page in bounded batches in API order', async () => {
  const limit = MAX_INDICATOR_FILTER_RESULTS;
  const indicators = Array.from({ length: limit + 1 }, (_, i) => ({
    ...indicatorDetail(i + 1),
    latestPeriod: observation(),
  }));
  const { args, api } = setup(
    'tier=lower&t=diabetes&columns-topic=value&sort=trend-desc&ga=E92000001&page=9',
    {
      'GET /api/indicators/search': ({ path }) => {
        const params = new URL(path, 'http://localhost').searchParams;
        expect(params.getAll('areaCode')).toEqual([area.code]);
        expect(params.get('sort')).toBe('trend-desc');
        expect(params.get('t')).toBe('diabetes');
        const page = Number(params.get('page') ?? 1);
        return {
          page,
          total: indicators.length,
          limit,
          indicators: indicators.slice((page - 1) * limit, page * limit),
        };
      },
      'GET /api/indicator-data': ({ path }) => {
        const ids = new URL(path, 'http://localhost').searchParams.getAll('indicator');
        expect(ids.length).toBeLessThanOrEqual(MAX_TABLE_INDICATORS_PER_REQUEST);
        return ids.reverse().map((id) => ({
          detail: indicatorDetail(Number(id)),
          areaData: [{ areaCode: area.code, areaName: area.name, observations: [observation()] }],
        }));
      },
    },
  );
  const response = await loader(args);
  expect(response.headers.get('Content-Type')).toContain('text/csv');
  const [header, ...rows] = (await response.text()).trim().split('\n');
  expect(header).toBe(
    'Indicator,Topics,Unit,Cornwall calculated value,Cornwall period,Cornwall comparison summary,England calculated value',
  );
  expect(rows.map((row) => row.split(',')[0])).toEqual(indicators.map(({ name }) => name));
  expect(api.calls.filter(({ path }) => path.startsWith('/api/indicators/search'))).toHaveLength(2);
  expect(api.calls.some(({ path }) => path.includes('/range'))).toBe(false);
});

it('includes every available column for the all-data link', async () => {
  const detail = {
    ...indicatorDetail(),
    topics: [
      { slug: 'cancer', title: 'Cancer' },
      { slug: 'diabetes', title: 'Diabetes' },
    ],
  };
  const { args, api } = setup(topicAllDataSearch(area.code, 'lower'), {
    'GET /api/indicators/search': {
      total: 1,
      limit: 200,
      indicators: [{ ...detail, latestPeriod: observation() }],
    },
    'GET /api/indicator-data': [
      {
        detail,
        areaData: [{ areaCode: area.code, areaName: area.name, observations: [observation()] }],
      },
    ],
    'GET /api/indicators/108/range?tier=lower': { periods: [] },
  });
  const response = await loader(args);
  expect(api.calls.map(({ path }) => path)).toContain(
    '/api/indicators/search?areaCode=E06000052&sort=name-asc',
  );
  const [header, row] = (await response.text()).split('\n');
  expect(row?.startsWith(`${detail.name},Cancer; Diabetes,`)).toBe(true);
  expect(header).toBe(
    'Indicator,Topics,Unit,Most recent period,Last updated,Cornwall trend (last 5 periods),Cornwall count,Cornwall calculated value,Cornwall period,Cornwall comparison summary,England lowest,England 25th percentile,England 75th percentile,England highest,England count,England calculated value',
  );
});

it('rejects invalid codes and unsupported areas', async () => {
  await expect(loader(setup('', {}, 'not-a-code').args)).rejects.toMatchObject({ status: 404 });
  await expect(
    loader(
      setup('', { 'GET /api/areas/lookup': [{ ...area, displayGroup: 'GP practices' }] }).args,
    ),
  ).rejects.toMatchObject({ status: 404 });
});
