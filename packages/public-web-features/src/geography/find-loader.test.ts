import { DEFAULT_AREA_SEARCH_RESULTS } from '@fphd/public-api-features/contract';
import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient, type FakeApiStubs, fails } from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { expect, it } from 'vitest';
import { loadFindGeography } from './find-loader.ts';

const cornwall = {
  name: 'Cornwall',
  code: 'E06000052',
  displayGroup: 'Local authorities',
  areaType: 'Unitary authority',
};

function load(search: string, stubs: FakeApiStubs = {}) {
  const context = new RouterContextProvider();
  context.set(apiContext, createFakeApiClient({ 'GET /api/areas': [], ...stubs }));
  return loadFindGeography({
    context,
    request: new Request(`http://localhost/geography${search}`),
    params: {},
    url: new URL(`http://localhost/geography${search}`),
    pattern: '/geography',
  });
}

it('splits the complete catalogue by tier and disambiguates names before limiting each level', async () => {
  const areas = Array.from({ length: 135 }, (_, i) => ({
    code: `E02${String(i).padStart(6, '0')}`,
    name: i === 134 ? 'Area 0' : `Area ${i}`,
  }));
  const { groups, result } = await load('', {
    'GET /api/areas': ({ path }) => {
      expect(path).not.toContain('limit=');
      return [
        { displayGroup: 'Middle-layer super output areas', areas },
        { displayGroup: 'Local authorities', areas: [cornwall] },
      ];
    },
  });
  expect(result).toBeNull();
  expect(groups?.map((g) => g.total)).toEqual([1, 1, 135]);
  expect(groups?.[2]?.areas).toHaveLength(100);
  expect(groups?.[2]?.areas[0]?.name).toBe('Area 0 (E02000000)');
});

it('searches by name, hiding non-public groups and unmatched tiers', async () => {
  const { groups } = await load('?q=%20cOrN%20', {
    'GET /api/areas/search?q=cOrN&limit=50': [
      cornwall,
      { ...cornwall, displayGroup: 'GP practices' },
    ],
  });
  expect(groups?.map((g) => g.name)).toEqual([
    'Upper-tier local authorities',
    'Lower-tier local authorities',
  ]);
});

it('counts all matches when other levels fill the resource limit', async () => {
  const { groups } = await load('?q=wall', {
    'GET /api/areas/search': Array(DEFAULT_AREA_SEARCH_RESULTS).fill({
      ...cornwall,
      displayGroup: 'GP practices',
    }),
    'GET /api/areas': [
      {
        displayGroup: 'Local authorities',
        areas: [cornwall, { code: 'E07000001', name: 'Other' }],
      },
    ],
  });
  expect(groups?.map((g) => g.total)).toEqual([1, 1]);
});

it.each([
  ['', 'Enter a postcode'],
  ['++', 'Enter a postcode'],
  ['TR11', 'Enter a full UK postcode, like TR11 3PX'],
])('validates "%s" before lookup', async (input, error) => {
  expect((await load(`?postcode=${input}`)).result?.error).toBe(error);
});

it('normalises the postcode and orders both council tiers and country regardless of API order', async () => {
  const { result } = await load('?postcode=+tr11++3px+', {
    'GET /api/areas/postcode?postcode=TR113PX': {
      postcode: 'TR11 3PX',
      areas: [
        { ...cornwall, code: 'E92000001', name: 'England', displayGroup: null },
        { ...cornwall, code: 'E12000009', displayGroup: 'Statistical regions' },
        cornwall,
        { ...cornwall, code: 'E40000006', displayGroup: 'NHS regions' },
        { ...cornwall, code: 'E02003915', displayGroup: 'Middle-layer super output areas' },
        { ...cornwall, code: 'E54000036', displayGroup: 'Integrated care boards' },
      ],
    },
  });
  expect(result?.rows?.map((row) => row.code)).toEqual([
    'E54000036',
    'E06000052',
    'E06000052',
    'E02003915',
    'E40000006',
    'E12000009',
    'E92000001',
  ]);
});

it('keeps unknown postcodes distinct from unexpected failures', async () => {
  const lookup = (status: number) =>
    load('?postcode=tr113px', { 'GET /api/areas/postcode': fails(new Response(null, { status })) });
  expect((await lookup(404)).result).toEqual({ postcode: 'TR11 3PX' });
  expect((await lookup(503)).result).toMatchObject({ failed: true });
});

it('keeps postcode results when browsing fails', async () => {
  const data = await load('?postcode=tr113px', {
    'GET /api/areas': fails(new Error()),
    'GET /api/areas/postcode': { postcode: 'TR11 3PX', areas: [cornwall] },
  });
  expect(data.groups).toBeNull();
  expect(data.result?.rows?.[0]?.name).toBe('Cornwall');
});
it('matches a name with repeated spaces', async () => {
  const { groups } = await load('?q=South++West', {
    'GET /api/areas/search': [
      { ...cornwall, name: 'South West', code: 'E12000009', displayGroup: 'Statistical regions' },
    ],
  });
  expect(groups).toHaveLength(1);
});
it('propagates aborted searches', async () => {
  const error = new DOMException('Disconnected', 'AbortError');
  await expect(load('', { 'GET /api/areas': fails(error) })).rejects.toBe(error);
});
