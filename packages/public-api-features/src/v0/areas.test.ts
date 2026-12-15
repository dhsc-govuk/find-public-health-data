import type { AreaFilters, AreaRepository, AreaRow } from '@fphd/db';
import { createFakeRepositories } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import express, { type Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { AREA_COLUMNS, AREA_TYPE_COLUMNS, areasRouter, bySearchRank } from './areas.ts';
import { snakeCase } from './names.ts';
import { expectToMatchSpec, specColumns } from './openapi.testing.ts';

const durham: AreaRow = {
  code: 'E06000047',
  name: 'County Durham',
  level: 'counties-and-unitary-authorities',
  validFrom: '2009-04-01',
  validTo: null,
};
const northEast: AreaRow = {
  code: 'E12000001',
  name: 'North East',
  level: 'regions',
  validFrom: '2009-01-01',
  validTo: null,
};
const england: AreaRow = {
  code: 'E92000001',
  name: 'England',
  level: 'england',
  validFrom: '2009-01-01',
  validTo: null,
};

/** County Durham's region and England, as the database links them. */
async function durhamAncestors() {
  return [
    { ...northEast, childCode: 'E06000047', depth: 1 },
    { ...england, childCode: 'E06000047', depth: 2 },
  ];
}

function createTestApp(areas: Partial<AreaRepository> = {}): Express {
  const repositories = createFakeRepositories({
    reference: { dataVersion: async () => 'v1' },
    areas: {
      listLevels: async () => [
        { slug: 'england', name: 'England', hierarchy: null, parentLevels: [] },
        {
          slug: 'regions',
          name: 'Regions',
          hierarchy: 'administrative',
          parentLevels: ['england'],
        },
        {
          slug: 'counties-and-unitary-authorities',
          name: 'Counties and unitary authorities',
          hierarchy: 'administrative',
          parentLevels: ['regions', 'england'],
        },
      ],
      listNeighbours: async () => [],
      listAncestors: async () => [],
      ...areas,
    },
  });
  const app = express();
  app.use(areasRouter(repositories.areas, repositories.reference));
  return app;
}

async function getJson(app: Express, path: string) {
  return request(app).get(path).set('Accept', 'application/json');
}

describe('GET /v0/area-types', () => {
  it('lists the levels with their parents, nearest first', async () => {
    const response = await getJson(createTestApp(), '/v0/area-types');

    expect(response.status).toBe(200);
    expectToMatchSpec('/v0/area-types', 200, response.body);
    expect(response.body.data[2]).toEqual({
      slug: 'counties-and-unitary-authorities',
      name: 'Counties and unitary authorities',
      hierarchy: 'administrative',
      parent_types: ['regions', 'england'],
    });
  });

  it('narrows the list to the slugs asked for', async () => {
    const response = await getJson(createTestApp(), '/v0/area-types?slug=england,regions');

    expect(response.body.data.map(({ slug }: { slug: string }) => slug)).toEqual([
      'england',
      'regions',
    ]);
  });

  it('writes parent types separated by spaces in CSV', async () => {
    const response = await request(createTestApp()).get('/v0/area-types');

    expect(AREA_TYPE_COLUMNS.map(snakeCase)).toEqual(specColumns('AreaType'));
    expect(response.text.split('\r\n')[3]).toBe(
      'counties-and-unitary-authorities,Counties and unitary authorities,administrative,regions england',
    );
  });
});

describe('bySearchRank', () => {
  const area = (code: string, name: string) => ({
    code,
    name,
    level: 'regions',
    validFrom: null,
    validTo: null,
  });

  it('puts an exact code first, then codes and names that start with the text', () => {
    const rows = [
      area('E1', 'North East'),
      area('E06000047', 'County Durham'),
      area('E06000005', 'Darlington'),
    ];

    expect(bySearchRank(rows, 'e06000047').map(({ code }) => code)).toEqual([
      'E06000047',
      'E06000005',
      'E1',
    ]);
    expect(bySearchRank(rows, 'county').map(({ code }) => code)[0]).toBe('E06000047');
  });
});

describe('GET /v0/areas', () => {
  it('finds the areas of a level as they stand today, with their parents', async () => {
    const find = vi.fn(async (_filters: AreaFilters) => [durham]);
    const response = await getJson(
      createTestApp({ find, listAncestors: durhamAncestors }),
      '/v0/areas?area_type=counties-and-unitary-authorities',
    );

    expect(response.status).toBe(200);
    expectToMatchSpec('/v0/areas', 200, response.body);
    expect(response.body.data).toEqual([
      {
        code: 'E06000047',
        name: 'County Durham',
        type: 'counties-and-unitary-authorities',
        valid_from: '2009-04-01',
        valid_to: null,
        parents: [
          expect.objectContaining({ code: 'E12000001', type: 'regions' }),
          expect.objectContaining({ code: 'E92000001', type: 'england' }),
        ],
      },
    ]);
    expect(find).toHaveBeenCalledWith({
      level: 'counties-and-unitary-authorities',
      on: new Date().toISOString().slice(0, 10),
    });
  });

  it('takes boundaries on the first day of the date given', async () => {
    const find = vi.fn(async (_filters: AreaFilters) => []);
    await getJson(
      createTestApp({ find }),
      '/v0/areas?area_type=counties-and-unitary-authorities&boundaries=2020',
    );

    expect(find).toHaveBeenCalledWith(expect.objectContaining({ on: '2020-01-01' }));
  });

  it('finds areas named by code whatever their boundaries', async () => {
    const find = vi.fn(async (_filters: AreaFilters) => [durham]);
    await getJson(createTestApp({ find }), '/v0/areas?area=E06000047');

    expect(find).toHaveBeenCalledWith({ codes: ['E06000047'] });
  });

  it('refuses area and areaType together', async () => {
    const response = await getJson(createTestApp(), '/v0/areas?area=E06000047&area_type=regions');

    expect(response.status).toBe(400);
    expect(response.body.invalid_params).toEqual([
      { name: 'area_type', reason: 'cannot be used with area' },
    ]);
  });

  it('refuses parent and boundaries without areaType', async () => {
    const response = await getJson(createTestApp(), '/v0/areas?parent=E12000001&boundaries=2021');

    expect(response.status).toBe(400);
    expect(response.body.invalid_params).toEqual([
      { name: 'parent', reason: 'needs area_type' },
      { name: 'boundaries', reason: 'needs area_type' },
    ]);
  });

  it('refuses an area type that does not exist', async () => {
    const response = await getJson(createTestApp(), '/v0/areas?area_type=counties');

    expect(response.status).toBe(400);
  });

  it("writes the spec's columns in CSV", async () => {
    const response = await request(
      createTestApp({ find: async () => [durham], listAncestors: durhamAncestors }),
    ).get('/v0/areas?area=E06000047');

    expect(AREA_COLUMNS.map(snakeCase)).toEqual(specColumns('AreaSummary'));
    expect(response.text.split('\r\n')[1]).toBe(
      'E06000047,County Durham,counties-and-unitary-authorities,2009-04-01,,E12000001 E92000001',
    );
  });
});

describe('GET /v0/areas/{code}', () => {
  it('returns the areas of the levels above it, adding England where no link says so', async () => {
    const app = createTestApp({
      find: async ({ codes }: AreaFilters) =>
        codes?.[0] === 'E92000001' ? [england] : codes?.[0] === 'E06000047' ? [durham] : [],
      listAncestors: async () => [
        { ...northEast, childCode: 'E06000047', depth: 1 },
        {
          ...northEast,
          childCode: 'E06000047',
          code: 'Cl_L2_6ar',
          level: 'ons-2011-groups',
          depth: 1,
        },
      ],
    });

    const response = await getJson(app, '/v0/areas/E06000047');

    expect(response.status).toBe(200);
    expectToMatchSpec('/v0/areas/{code}', 200, response.body);
    expect(response.body.parents.map((parent: { code: string }) => parent.code)).toEqual([
      'E12000001',
      'E92000001',
    ]);
  });

  it('lists its statistical neighbours, most similar first, and the model they come from', async () => {
    const darlington = { ...durham, code: 'E06000005', name: 'Darlington' };
    const app = createTestApp({
      find: async ({ codes }: AreaFilters) =>
        codes?.includes('E06000005') ? [darlington, northEast] : [durham],
      listAncestors: async () => [],
      listNeighbours: async () => [{ code: 'E06000047', neighbours: ['E12000001', 'E06000005'] }],
    });

    const response = await getJson(app, '/v0/areas/E06000047');

    expectToMatchSpec('/v0/areas/{code}', 200, response.body);
    expect(response.body.statistical_neighbours).toEqual({
      model: 'NHS England peer groups (2024)',
      areas: [
        expect.objectContaining({ code: 'E12000001' }),
        expect.objectContaining({ code: 'E06000005' }),
      ],
    });
  });

  it('answers 404 for a code no area has', async () => {
    const response = await getJson(createTestApp({ find: async () => [] }), '/v0/areas/X1');

    expect(response.status).toBe(404);
  });
});
