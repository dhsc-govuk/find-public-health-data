import { createFakeApiClient, type FakeApiStubs, fails } from '@fphd/web-server/testing';
import { expect, it } from 'vitest';
import { loadOverview } from './overview-loader.ts';

const trends = {
  total: 0,
  better: 0,
  worse: 0,
  unchanged: 0,
  increasing: 0,
  decreasing: 0,
  unavailable: 0,
};

function fakeApi(stubs: FakeApiStubs = {}) {
  return createFakeApiClient({
    'GET /api/areas/trends': trends,
    'GET /api/areas/indicators-of-interest': { rankedAreas: 153, indicators: [] },
    'GET /api/areas/parents': [],
    'GET /api/indicators/92708/data': fails(new Response(null, { status: 404 })),
    'GET /api/areas/neighbours': [
      { code: 'E06000052', neighbours: ['E10000008', 'E06000066', 'E10000099'] },
    ],
    'GET /api/areas/lookup': [
      { code: 'E06000066', name: 'Somerset', areaType: 'UA', displayGroup: 'Local authorities' },
      { code: 'E10000008', name: 'Devon', areaType: 'County', displayGroup: 'Local authorities' },
    ],
    ...stubs,
  });
}

it('names the neighbours, most similar first, without any that are not current', async () => {
  const api = fakeApi();
  const overview = await loadOverview(api, 'E06000052', 'upper');
  expect(overview.neighbours).toEqual([
    { code: 'E10000008', name: 'Devon' },
    { code: 'E06000066', name: 'Somerset' },
  ]);
  expect(api.calls.map(({ path }) => path)).toContain(
    '/api/areas/indicators-of-interest?areaCode=E06000052&tier=upper',
  );
});

it('ranks a lower-tier council in its tier and gives it no neighbours', async () => {
  const api = fakeApi();
  const overview = await loadOverview(api, 'E06000052', 'lower');
  const paths = api.calls.map(({ path }) => path);
  expect(overview.neighbours).toEqual([]);
  expect(paths).toContain('/api/areas/indicators-of-interest?areaCode=E06000052&tier=lower');
  expect(paths.some((path) => path.startsWith('/api/areas/neighbours'))).toBe(false);
});

it('compares England with nothing', async () => {
  const api = fakeApi();
  const overview = await loadOverview(api, 'E92000001', undefined);
  expect(overview.interest).toBeNull();
  expect(api.calls.some(({ path }) => path.includes('of-interest'))).toBe(false);
});

it.each([
  ['areas/trends', 'trends'],
  ['areas/indicators-of-interest', 'interest'],
  ['areas/parents', 'population'],
  ['indicators/92708/data', 'population'],
  ['areas/neighbours', 'neighbours'],
])('isolates failure of %s', async (path, key) => {
  const normal = await loadOverview(fakeApi(), 'E06000052', 'upper');
  const api = fakeApi({ [`GET /api/${path}`]: fails(new Response(null, { status: 503 })) });
  expect(await loadOverview(api, 'E06000052', 'upper')).toEqual({ ...normal, [key]: undefined });
});
it('propagates an aborted overview', async () => {
  const error = new DOMException('Disconnected', 'AbortError');
  await expect(
    loadOverview(fakeApi({ 'GET /api/areas/trends': fails(error) }), 'E06000052', 'upper'),
  ).rejects.toBe(error);
});
