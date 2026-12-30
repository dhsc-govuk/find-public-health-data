import { apiContext } from '@fphd/web-server/api-context';
import { searchPageSizeContext } from '@fphd/web-server/search-page-size-context';
import { createFakeApiClient, type FakeApiStubs, fails } from '@fphd/web-server/testing';
import { type LoaderFunctionArgs, RouterContextProvider } from 'react-router';
import { expect, it } from 'vitest';
import { indicatorDetail, observation, sex } from '../indicator/view.testing.ts';
import { loadData } from './data-loader.ts';
import { loadGeographyPage } from './detail-loader.ts';

const cornwall = {
  code: 'E06000052',
  name: 'Cornwall',
  areaType: 'UA unchanged',
  displayGroup: 'Local authorities',
};
const trends = {
  total: 0,
  better: 0,
  worse: 0,
  unchanged: 0,
  increasing: 0,
  decreasing: 0,
  unavailable: 0,
};

function setup(path: string, stubs: FakeApiStubs = {}) {
  const api = createFakeApiClient({
    'GET /api/areas/lookup': [cornwall],
    'GET /api/areas/parents': [
      { code: cornwall.code, parentCode: 'E12000009', parentName: 'South West' },
    ],
    'GET /api/areas/trends': trends,
    'GET /api/areas/indicators-of-interest': { rankedAreas: 153, indicators: [] },
    'GET /api/areas/neighbours': [],
    'GET /api/indicators/92708/data': fails(new Response(null, { status: 404 })),
    'GET /api/indicators/facets': {
      topics: [{ slug: 'diabetes', title: 'Diabetes' }],
      classifications: [],
      sources: ['NHS'],
      valueTypes: [],
      yearTypes: [],
    },
    'GET /api/indicators/search': { total: 0, limit: 10, indicators: [] },
    ...stubs,
  });
  const context = new RouterContextProvider();
  context.set(apiContext, api);
  context.set(searchPageSizeContext, 10);
  const url = new URL(`http://localhost/geography/${path}`);
  const args = {
    context,
    params: { code: url.pathname.split('/')[2]?.replace('.data', '') },
    request: new Request(url),
    url,
    pattern: '/geography/:code',
  } as LoaderFunctionArgs;
  return { api, args };
}

it.each(['e06000052.data', 'E06000052/', 'E06000052/_.data'])(
  'keeps tier and tab on a canonical redirect for %s',
  async (path) => {
    const { args } = setup(`${path}?tier=lower&tab-geography=data&_routes=x`);
    const response = await loadGeographyPage(args).catch((error: Response) => error);
    expect(response).toMatchObject({ status: 301 });
    expect(response instanceof Response && response.headers.get('Location')).toBe(
      '/geography/E06000052?tier=lower&tab-geography=data',
    );
  },
);

it.each([
  { reason: 'unknown', lookup: [] },
  { reason: 'unsupported', lookup: [{ ...cornwall, displayGroup: 'GP practices' }] },
])('rejects $reason areas', async ({ lookup }) => {
  const { args } = setup(cornwall.code, { 'GET /api/areas/lookup': lookup });
  await expect(loadGeographyPage(args)).rejects.toMatchObject({ status: 404 });
});

it('defers navigation data and handles an unpublished population indicator', async () => {
  const { args, api } = setup('E06000052.data?tier=lower');
  const result = await loadGeographyPage(args);
  expect(result.area.caption).toBe('Lower-tier local authority');
  await expect(result.overview).resolves.toMatchObject({ population: null, neighbours: [] });
  await expect(result.content).resolves.toMatchObject({ total: 0 });
  expect(api.calls.map((c) => c.path)).toContain(
    '/api/indicators/92708/data?areaCode=E06000052&areaCode=E92000001&areaCode=E12000009',
  );
});

it('returns a change made on the Data tab whole, so the next choice builds on it', async () => {
  const { args } = setup('E06000052.data?tab-geography=data&sort=name-desc');
  const result = await loadGeographyPage(args);
  expect(result.content).toMatchObject({ total: 0, sort: 'name-desc' });
  expect(result.overview).toMatchObject({ neighbours: [] });
});

it('fixes the area, requests one sorted page and uses its local period with the matching England figure', async () => {
  const detail = indicatorDetail(108);
  const earlier = { ...observation(0), fromDate: '2023-01-01', toDate: '2023-12-31' };
  const { args, api } = setup('E06000052?page=2&sort=name-desc&as=E92000001&areaCode=E12000009', {
    'GET /api/indicators/search?areaCode=E06000052&sort=name-desc&page=2&limit=10': {
      page: 2,
      total: 11,
      limit: 10,
      indicators: [{ ...detail, topics: [], classifications: [], latestPeriod: observation() }],
    },
    'GET /api/indicator-data?indicator=108&areaCode=E92000001&areaCode=E06000052': [
      {
        detail,
        areaData: [
          { areaCode: cornwall.code, areaName: cornwall.name, observations: [earlier] },
          {
            areaCode: 'E92000001',
            areaName: 'England',
            observations: [{ ...earlier, value: 42 }, observation(99)],
          },
        ],
      },
    ],
    'GET /api/indicators/108/range': { periods: [] },
  });
  const result = await loadGeographyPage(args);
  expect(await result.content).toMatchObject({
    page: 2,
    total: 11,
    table: { rows: [{ period: '2023', cells: [{ value: 0 }], england: { value: 42 } }] },
  });
  expect(api.calls.filter((c) => c.path.startsWith('/api/areas/lookup'))).toHaveLength(1);
});

it('shows a row for each sex and the spread across the chosen council tier', async () => {
  const detail = indicatorDetail(108);
  const { api, args } = setup('E06000052?tier=lower', {
    'GET /api/indicators/search?areaCode=E06000052&sort=name-asc&page=1&limit=10': {
      page: 1,
      total: 1,
      limit: 10,
      indicators: [{ ...detail, topics: [], classifications: [], latestPeriod: observation() }],
    },
    'GET /api/indicator-data?indicator=108&areaCode=E92000001&areaCode=E06000052': [
      {
        detail,
        areaData: [
          {
            areaCode: cornwall.code,
            areaName: cornwall.name,
            observations: [observation(6.9, [sex('Male')]), observation(7.5, [sex('Female')])],
          },
        ],
      },
    ],
    'GET /api/indicators/108/range': {
      periods: ['Male', 'Female'].map((segment, i) => ({
        fromDate: '2024-01-01',
        toDate: '2024-12-31',
        segment,
        min: i + 1,
        max: i + 11,
        p25: 4,
        p75: 9,
      })),
    },
  });
  const { table } = await (await loadGeographyPage(args)).content;
  const requested = api.calls.map(({ path }) => path);
  expect(requested).toContain('/api/indicators/108/range?tier=lower');
  expect(requested).toContain('/api/indicators/facets?areaCode=E06000052');
  expect(table.rows.map((row) => row.cells[0]?.range)).toMatchObject([
    { min: 2, max: 12 },
    { min: 1, max: 11 },
  ]);
  expect(table.rows.map(({ suffix, cells }) => [suffix, cells[0]?.value])).toEqual([
    ['(Female)', 7.5],
    ['(Male)', 6.9],
  ]);
});

it("shows the last real figure with England's for that period when the newest is blank", async () => {
  const detail = indicatorDetail(108);
  const year = (value: number | null, y: number) => ({
    ...observation(),
    value,
    fromDate: `${y}-01-01`,
    toDate: `${y}-12-31`,
  });
  const england = { areaCode: 'E92000001', areaName: 'England' };
  const { args } = setup('E06000052', {
    'GET /api/indicators/search?areaCode=E06000052&sort=name-asc&page=1&limit=10': {
      page: 1,
      total: 1,
      limit: 10,
      indicators: [{ ...detail, topics: [], classifications: [], latestPeriod: observation() }],
    },
    'GET /api/indicator-data?indicator=108&areaCode=E92000001&areaCode=E06000052': [
      {
        detail,
        areaData: [
          { ...england, observations: [year(88, 2024)] },
          {
            areaCode: cornwall.code,
            areaName: cornwall.name,
            observations: [year(95, 2019), year(null, 2024)],
          },
        ],
      },
    ],
    'GET /api/indicators/108/data?areaCode=E92000001': {
      ...england,
      observations: [year(90, 2019), year(88, 2024)],
    },
    'GET /api/indicators/108/range': { periods: [] },
  });
  const { table } = await (await loadGeographyPage(args)).content;
  expect(table.rows).toMatchObject([
    { period: '2019', cells: [{ value: 95 }], england: { value: 90 } },
  ]);
});

it('loads GP registrations for an ICB, England and its NHS region', async () => {
  const code = 'E54000053';
  const { args, api } = setup(code, {
    'GET /api/areas/lookup': [
      { code, name: 'Devon', areaType: 'ICBs', displayGroup: 'Integrated care boards' },
    ],
    'GET /api/areas/parents': [{ code, parentCode: 'E40000007', parentName: 'South West' }],
    'GET /api/indicators/337/data': [],
  });
  await (await loadGeographyPage(args)).overview;
  const paths = api.calls.map(({ path }) => path);
  expect(paths).toContain('/api/areas/parents?areaCode=E54000053&parentType=NHS%20regions');
  expect(paths).toContain(
    '/api/indicators/337/data?areaCode=E54000053&areaCode=E92000001&areaCode=E40000007',
  );
});

it('loads GP registrations for an NHS region and England without looking up a parent', async () => {
  const code = 'E40000007';
  const { args, api } = setup(code, {
    'GET /api/areas/lookup': [
      { code, name: 'South West', areaType: 'NHS regions', displayGroup: 'NHS regions' },
    ],
    'GET /api/indicators/337/data': [],
  });
  await (await loadGeographyPage(args)).overview;
  const paths = api.calls.map(({ path }) => path);
  expect(paths.some((path) => path.startsWith('/api/areas/parents'))).toBe(false);
  expect(paths).toContain('/api/indicators/337/data?areaCode=E40000007&areaCode=E92000001');
});

it.each(['period-desc', 'trend-asc', 'trend-desc', 'trend-better', 'trend-worse'])(
  'passes %s and offered filters to a single page for the route area',
  async (sort) => {
    const { args, api } = setup(
      `E06000052?tier=lower&ga=E92000001&geo=Local+authorities&areaCode=E12000009&subtopic=x&t=diabetes&t=unknown&source=NHS&fromYear=2020&sort=${sort}&page=3`,
      { 'GET /api/indicators/search': { page: 3, total: 21, limit: 10, indicators: [] } },
    );
    const result = await loadGeographyPage(args);
    expect(result.area.council).toBe('lower');
    expect(await result.content).toMatchObject({
      sort,
      search: { topics: ['diabetes'], sources: ['NHS'], gaCodes: [], geoLevels: [] },
    });
    const queries = api.calls.filter(({ path }) => path.startsWith('/api/indicators/search'));
    expect(queries).toHaveLength(2);
    expect(queries.at(-1)?.path).toBe(
      `/api/indicators/search?t=diabetes&src=NHS&areaCode=E06000052&fromYear=2020&sort=${sort}&sortArea=E06000052&page=3&limit=10`,
    );
  },
);

it('redirects a no-script addition before streaming and keeps the lower tier', async () => {
  const { args } = setup('E06000052.data?tier=lower&t-add=Diabetes&page=4&_routes=x');
  const response = await loadGeographyPage(args).catch((error: Response) => error);
  expect(response instanceof Response && response.headers.get('Location')).toBe(
    '/geography/E06000052?tier=lower&tab-geography=data&t=diabetes',
  );
});

it('redirects an out-of-range data page before streaming', async () => {
  const { args } = setup(
    'E06000052.data?tier=lower&tab-geography=data&page=9999&t=diabetes&_routes=x',
    { 'GET /api/indicators/search': { page: 3, total: 21, limit: 10, indicators: [] } },
  );
  const response = await loadGeographyPage(args).catch((error: Response) => error);
  expect(response instanceof Response && response.headers.get('Location')).toBe(
    '/geography/E06000052?tier=lower&tab-geography=data&page=3&t=diabetes',
  );
});

it.each(['page', 'CSV'])(
  'uses local sex rows despite a blank newest period in the %s model',
  async (view) => {
    const detail = indicatorDetail(108);
    const male = observation(5, [sex('Male')]);
    const female = observation(6, [sex('Female')]);
    const england = {
      areaCode: 'E92000001',
      areaName: 'England',
      observations: [observation(10), male, female],
    };
    const { args } = setup(cornwall.code, {
      'GET /api/indicators/search': {
        page: 1,
        total: 1,
        limit: 10,
        indicators: [{ ...detail, topics: [], classifications: [], latestPeriod: observation() }],
      },
      'GET /api/indicator-data': [
        {
          detail,
          areaData: [
            england,
            {
              areaCode: cornwall.code,
              areaName: cornwall.name,
              observations: [
                male,
                female,
                { ...male, value: null, fromDate: '2025-01-01', toDate: '2025-12-31' },
              ],
            },
          ],
        },
      ],
      'GET /api/indicators/108/data': england,
      'GET /api/indicators/108/range': { periods: [] },
    });
    const { table } =
      view === 'page'
        ? await (await loadGeographyPage(args)).content
        : await loadData(args, cornwall, 'upper', args.url, undefined, false);
    expect(table.rows.map((row) => [row.suffix, row.cells[0]?.value])).toEqual([
      ['(Female)', 6],
      ['(Male)', 5],
    ]);
  },
);
