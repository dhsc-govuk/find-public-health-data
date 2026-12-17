import { once } from 'node:events';
import { get } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AreaFilters, DataQuery, DataRowRecord, Repositories } from '@fphd/db';
import { createFakeRepositories } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import express, { type Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { comparedToBenchmark, DATA_COLUMNS, dataRouter } from './data.ts';
import { snakeCase } from './names.ts';
import { expectToMatchSpec, specColumns } from './openapi.testing.ts';

const row: DataRowRecord = {
  shortId: 90366,
  indicatorSlug: 'life-expectancy-at-birth',
  indicatorName: 'Life expectancy at birth',
  polarity: 'higher-is-better',
  comparatorMethod: 'Confidence intervals overlapping reference value (95.0)',
  areaCode: 'E06000047',
  areaName: 'County Durham',
  areaLevel: 'counties-and-unitary-authorities',
  areaValidFrom: '2009-04-01',
  areaValidTo: null,
  fromDate: '2021-01-01',
  toDate: '2023-12-31',
  cumulative: false,
  sex: 'f',
  age: '0-4',
  ageFrom: 'P0Y',
  ageUnder: 'P5Y',
  deprivation: null,
  deprivationGroups: null,
  deprivationScheme: null,
  ethnicity: null,
  ethnicityScheme: null,
  socioeconomicGroup: null,
  socioeconomicGroupScheme: null,
  religion: null,
  religionScheme: null,
  sexuality: null,
  sexualityScheme: null,
  category1Type: null,
  category1: null,
  value: 81.2,
  lowerCi95: 80.9,
  upperCi95: 81.5,
  lowerCi998: 80.7,
  upperCi998: 81.7,
  count: null,
  numerator: null,
  denominator: null,
  note: 'n101',
  benchmarkCode: 'E92000001',
  benchmarkValue: 83,
};

async function* batches(...lists: DataRowRecord[][]): AsyncIterable<DataRowRecord[]> {
  yield* lists;
}

const levels = [
  { slug: 'england', name: 'England', hierarchy: null, parentLevels: [] },
  {
    slug: 'regions',
    name: 'Regions',
    hierarchy: 'administrative' as const,
    parentLevels: ['england'],
  },
  {
    slug: 'counties-and-unitary-authorities',
    name: 'Counties and unitary authorities',
    hierarchy: 'administrative' as const,
    parentLevels: ['regions', 'england'],
  },
];

function createTestApp(
  stream = vi.fn((_query: DataQuery) => batches([row])),
  areaStubs: Partial<Repositories['areas']> = {},
): Express {
  const app = express();
  app.use(
    dataRouter(
      createFakeRepositories({
        reference: { dataVersion: async () => 'v1' },
        areas: {
          listLevels: async () => levels,
          find: async ({ codes }: AreaFilters) => [
            codes?.includes('E92000001')
              ? {
                  code: 'E92000001',
                  name: 'England',
                  level: 'england',
                  validFrom: null,
                  validTo: null,
                }
              : {
                  code: 'E06000047',
                  name: 'County Durham',
                  level: 'counties-and-unitary-authorities',
                  validFrom: null,
                  validTo: null,
                },
          ],
          listAncestors: async () => [
            {
              code: 'E12000001',
              name: 'North East',
              level: 'regions',
              validFrom: null,
              validTo: null,
              childCode: 'E06000047',
              depth: 1,
            },
          ],
          ...areaStubs,
        },
        data: { stream },
      }),
    ),
  );
  return app;
}

describe('comparedToBenchmark', () => {
  it.each([
    ['worse', { lowerCi95: 80.9, upperCi95: 81.5, benchmarkValue: 83 }],
    ['better', { lowerCi95: 84, upperCi95: 85, benchmarkValue: 83 }],
    ['similar', { lowerCi95: 82, upperCi95: 84, benchmarkValue: 83 }],
  ] as const)('judges %s where higher is better', (expected, values) => {
    expect(comparedToBenchmark({ ...row, ...values })).toBe(expected);
  });

  it('says higher or lower where neither is better', () => {
    expect(
      comparedToBenchmark({ ...row, polarity: 'no-polarity', lowerCi95: 84, upperCi95: 85 }),
    ).toBe('higher');
  });

  it('compares at 99.8% where the method names only that', () => {
    expect(
      comparedToBenchmark({
        ...row,
        comparatorMethod: 'Confidence intervals overlapping reference value (99.8)',
        lowerCi95: 83.5,
        lowerCi998: 82.5,
        upperCi998: 84,
      }),
    ).toBe('similar');
  });

  it('makes no comparison where the method makes none or a value is missing', () => {
    expect(comparedToBenchmark({ ...row, comparatorMethod: 'No comparison' })).toBe('not-compared');
    expect(
      comparedToBenchmark({ ...row, polarity: 'no-polarity', comparatorMethod: 'No comparison' }),
    ).toBe('not-compared');
    expect(comparedToBenchmark({ ...row, benchmarkValue: null })).toBe('not-compared');
  });

  it("is empty for the benchmark's own row", () => {
    expect(comparedToBenchmark({ ...row, areaCode: 'E92000001' })).toBeNull();
  });
});

describe('GET /v0/data', () => {
  it("writes the spec's columns in CSV, in order", async () => {
    const response = await request(createTestApp()).get('/v0/data');

    expect(DATA_COLUMNS.map(snakeCase)).toEqual(specColumns('DataRow'));
    const [header, first] = response.text.split('\r\n');
    expect(header).toBe(specColumns('DataRow').join(','));
    expect(first).toBe(
      '90366,life-expectancy-at-birth,Life expectancy at birth,E06000047,County Durham,counties-and-unitary-authorities,2009-04-01,,2021-01-01,2023-12-31,false,f,0-4,P0Y,P5Y,,,,,,,,,,,,,,81.2,80.9,81.5,80.7,81.7,,,,n101,E92000001,worse',
    );
  });

  it('streams JSON rows that match the spec', async () => {
    const app = createTestApp(vi.fn(() => batches([row], [{ ...row, sex: 'm' }])));
    const response = await request(app).get('/v0/data').set('Accept', 'application/json');

    expect(response.status).toBe(200);
    expectToMatchSpec('/v0/data', 200, response.body);
    expect(response.body.data.map((data: { sex: string }) => data.sex)).toEqual(['f', 'm']);
  });

  it('answers 500 without starting the response when the query fails', async () => {
    const failing = vi.fn(
      (): AsyncIterable<DataRowRecord[]> => ({
        [Symbol.asyncIterator]: () => ({
          next: async () => {
            throw new Error('canceling statement due to statement timeout');
          },
        }),
      }),
    );

    const response = await request(createTestApp(failing)).get('/v0/data');

    expect(response.status).toBe(500);
    expect(response.text).not.toContain('indicator.short_id');
  });

  it('closes the cursor when the client goes away before the first rows arrive', async () => {
    let release = () => {};
    const firstBatch = new Promise<void>((resolve) => {
      release = resolve;
    });
    let closed = false;
    const slow = vi.fn(async function* (): AsyncGenerator<DataRowRecord[]> {
      try {
        await firstBatch;
        yield [row];
        yield [row];
      } finally {
        closed = true;
      }
    });
    const server = createTestApp(slow).listen(0);
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;

    const client = get(`http://localhost:${port}/v0/data`);
    client.on('error', () => {});
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    client.destroy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await vi.waitFor(() => expect(closed).toBe(true));
    server.close();
  });

  it('runs no query when the client goes away while the route reads the areas', async () => {
    let release = () => {};
    const areasRead = new Promise<void>((resolve) => {
      release = resolve;
    });
    const find = vi.fn(async ({ codes }: AreaFilters) => {
      await areasRead;
      return (codes ?? []).map((code) => ({
        code,
        name: code,
        level: 'counties-and-unitary-authorities',
        validFrom: null,
        validTo: null,
      }));
    });
    const read = vi.fn();
    const stream = vi.fn(async function* (): AsyncGenerator<DataRowRecord[]> {
      read();
      yield [row];
    });
    const server = createTestApp(stream, { find }).listen(0);
    let responseClosed = false;
    server.on('request', (_request, response: NodeJS.EventEmitter) => {
      response.on('close', () => {
        responseClosed = true;
      });
    });
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;

    const client = get(`http://localhost:${port}/v0/data?area=E06000047&include=siblings`);
    client.on('error', () => {});
    await vi.waitFor(() => expect(find).toHaveBeenCalled());
    client.destroy();
    await vi.waitFor(() => expect(responseClosed).toBe(true));
    release();
    await vi.waitFor(() => expect(stream).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(read).not.toHaveBeenCalled();
    server.close();
  });

  it('stops reading rows when the client goes away', async () => {
    let closed = false;
    const endless = vi.fn(async function* (): AsyncGenerator<DataRowRecord[]> {
      try {
        while (true) {
          yield Array.from({ length: 1000 }, () => row);
          await new Promise((resolve) => setTimeout(resolve, 1));
        }
      } finally {
        closed = true;
      }
    });
    const server = createTestApp(endless).listen(0);
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;

    const client = get(`http://localhost:${port}/v0/data`);
    const [response] = (await once(client, 'response')) as [NodeJS.ReadableStream];
    await once(response, 'data');
    client.destroy();
    await vi.waitFor(() => expect(closed).toBe(true));
    server.close();
  });

  it('links to the metadata document and the indicators in the request', async () => {
    const response = await request(createTestApp()).get('/v0/data?indicator=90366');

    expect(response.headers.link).toBe(
      '</v0/data/metadata?indicator=90366>; rel="describedby"; type="application/csvm+json", </v0/indicators?short_id=90366>; rel="describedby"; type="application/json"',
    );
  });

  it('turns parameters into a query, with an empty item asking for rows not broken down', async () => {
    const stream = vi.fn((_query: DataQuery) => batches());
    await request(createTestApp(stream)).get(
      '/v0/data?indicator=90366,108&area_type=regions&boundaries=2021&to=2022-03&latest=5&sex=m,&age_from=P50Y&age_under=P70Y&benchmark=england',
    );

    expect(stream).toHaveBeenCalledWith({
      shortIds: [90366, 108],
      areas: { kind: 'level', level: 'regions', boundaries: '2021-01-01' },
      to: '2022-03-31',
      latest: 5,
      benchmark: 'england',
      filters: { sex: { values: ['m'], empty: true } },
      ageRange: { from: 'P50Y', under: 'P70Y' },
    });
  });

  it("adds an area's parents and England with include=parents", async () => {
    const stream = vi.fn((_query: DataQuery) => batches());
    await request(createTestApp(stream)).get('/v0/data?area=E06000047&include=parents');

    expect(stream.mock.calls[0]?.[0].areas).toEqual({
      kind: 'codes',
      codes: ['E06000047', 'E12000001', 'E92000001'],
    });
  });

  it("adds every area's statistical neighbours with one read", async () => {
    const stream = vi.fn((_query: DataQuery) => batches());
    const listNeighbours = vi.fn(async (codes: string[]) =>
      codes.map((code) => ({ code, neighbours: [`${code}-n`] })),
    );
    const app = createTestApp(stream, {
      find: async ({ codes }: AreaFilters) =>
        (codes ?? []).map((code) => ({
          code,
          name: code,
          level: 'counties-and-unitary-authorities',
          validFrom: null,
          validTo: null,
        })),
      listNeighbours,
    });

    await request(app).get('/v0/data?area=E06000047,E06000005&include=statistical-neighbours');

    expect(listNeighbours).toHaveBeenCalledTimes(1);
    expect(stream.mock.calls[0]?.[0].areas).toEqual({
      kind: 'codes',
      codes: ['E06000047', 'E06000005', 'E06000047-n', 'E06000005-n'],
    });
  });

  it('adds the siblings of areas under different parents with one read for their level', async () => {
    const stream = vi.fn((_query: DataQuery) => batches());
    const county = (code: string) => ({
      code,
      name: code,
      level: 'counties-and-unitary-authorities',
      validFrom: null,
      validTo: null,
    });
    const find = vi.fn(async ({ codes, parent }: AreaFilters) =>
      codes !== undefined
        ? codes.map(county)
        : [parent].flat().map((code) => county(`${code}-sibling`)),
    );
    const app = createTestApp(stream, {
      find,
      listAncestors: async (codes: readonly string[]) =>
        codes.map((childCode, index) => ({
          code: `E1200000${index + 1}`,
          name: `Region ${index + 1}`,
          level: 'regions',
          validFrom: null,
          validTo: null,
          childCode,
          depth: 1,
        })),
    });

    await request(app).get('/v0/data?area=E06000047,E06000005&include=siblings');

    const siblingReads = find.mock.calls.filter(([filters]) => filters.codes === undefined);
    expect(siblingReads).toHaveLength(1);
    expect(siblingReads[0]?.[0]).toMatchObject({
      level: 'counties-and-unitary-authorities',
      parent: ['E12000001', 'E12000002'],
    });
    expect(stream.mock.calls[0]?.[0].areas).toEqual({
      kind: 'codes',
      codes: ['E06000047', 'E06000005', 'E12000001-sibling', 'E12000002-sibling'],
    });
  });

  it('answers 304 without reading the areas include adds', async () => {
    const path = '/v0/data?area=E06000047&include=parents';
    const { etag } = (await request(createTestApp()).get(path)).headers;
    const find = vi.fn(async () => []);

    const response = await request(createTestApp(undefined, { find }))
      .get(path)
      .set('If-None-Match', etag ?? '');

    expect(response.status).toBe(304);
    expect(find).not.toHaveBeenCalled();
  });

  it.each([
    ['area=E06000047&area_type=regions', 'area_type'],
    ['latest=1&from=2020', 'from'],
    ['from=2023&to=2022', 'from'],
    ['parent=E12000001', 'parent'],
    ['include=parents', 'include'],
    ['area_type=counties', 'area_type'],
    ['benchmark=ccgs', 'benchmark'],
    ['sex=M', 'sex'],
    ['age_from=50', 'age_from'],
    ['age_from=P70Y&age_under=P50Y', 'age_under'],
    ['age_from=P1M&age_under=P30D', 'age_under'],
    ['age_from=P300000Y', 'age_from'],
    ['deprivation=11', 'deprivation'],
    ['deprivation=6&deprivation_groups=5', 'deprivation'],
  ])('refuses %s', async (query, name) => {
    const response = await request(createTestApp()).get(`/v0/data?${query}`);

    expect(response.status).toBe(400);
    expect(response.body.invalid_params.map((param: { name: string }) => param.name)).toContain(
      name,
    );
  });

  it.each([
    ['latest=1000000', 'latest', 'must be a whole number from 1 to 999999'],
    ['indicator=1234567890', 'indicator', 'must be indicator short ids of up to nine digits'],
    ['age_from=P10000Y', 'age_from', 'must be a duration of up to four digits'],
  ])('gives the limit when it refuses %s', async (query, name, reason) => {
    const response = await request(createTestApp()).get(`/v0/data?${query}`);

    expect(response.status).toBe(400);
    expect(response.body.invalid_params).toContainEqual({
      name,
      reason: expect.stringContaining(reason),
    });
  });
});

describe('GET /v0/data/metadata', () => {
  it('describes the columns and points at the catalogue', async () => {
    const response = await request(createTestApp()).get('/v0/data/metadata?indicator=90366');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^application\/csvm\+json/);
    expectToMatchSpec('/v0/data/metadata', 200, response.body, 'application/csvm+json');
    expect(response.body.url).toBe('/v0/data?indicator=90366');
    expect(response.body['rdfs:seeAlso']).toBe('/v0/indicators?short_id=90366');
    expect(response.body.tableSchema.columns).toHaveLength(DATA_COLUMNS.length);
  });
});
