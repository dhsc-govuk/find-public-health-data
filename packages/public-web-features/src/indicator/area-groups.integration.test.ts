import { createRepositories } from '@fphd/db';
import { apiLogin, createTestDb, type TestDb } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import { publicApiRoutes } from '@fphd/public-api-features';
import {
  areaDisplayGroupListSchema,
  areaLookupListSchema,
  areaParentListSchema,
} from '@fphd/public-api-features/contract';
import { createFakeApiClient } from '@fphd/web-server/testing';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type AreaDisplayGroup, loadAreasByCode, loadIndicatorAreas } from './v0-areas.ts';

const SHORT_IDS = [
  108, 241, 30309, 40501, 92026, 92031, 92033, 92443, 92708, 93279, 93622, 93861, 93995, 94194,
];

let database: TestDb;
let app: express.Express;
beforeAll(async () => {
  database = await createTestDb({ template: 'seeded' });
  app = express().use(
    publicApiRoutes(createRepositories(database.connectDb({ login: apiLogin('public_api') }))),
  );
});
afterAll(async () => {
  await database.drop();
});

const api = {
  ...createFakeApiClient(),
  async get<T>(path: string, schema: { parse(value: unknown): T }): Promise<T> {
    const response = await request(app).get(path).set('Accept', 'application/json');
    if (response.status !== 200) throw new Error(`${path} answered ${response.status}`);
    return schema.parse(response.body);
  },
};

const SHOWN = [
  'Integrated care boards',
  'Local authorities',
  'Middle-layer super output areas',
  'NHS regions',
  'Statistical regions',
];

/**
 * The same groups, in the same order, with every area the interim route lists, in its order,
 * named and placed under the same parent. v0 can list more. The interim route leaves out an area whose values
 * are all suppressed, and reads areas through the series read model, which the seed only partly
 * fills.
 */
function expectSameAreas(v0: AreaDisplayGroup[], interim: AreaDisplayGroup[]) {
  expect(v0.map(({ displayGroup }) => displayGroup)).toEqual(
    interim.map(({ displayGroup }) => displayGroup),
  );
  for (const [index, group] of v0.entries()) {
    const listed = new Set(interim[index]?.areas.map(({ code }) => code));
    expect(group.areas.filter(({ code }) => listed.has(code))).toEqual(interim[index]?.areas);
  }
}

describe('loadIndicatorAreas', () => {
  it.each(SHORT_IDS)('lists the areas the interim route lists for indicator %i', async (id) => {
    const interim = await api.get(`/api/indicators/${id}/areas`, areaDisplayGroupListSchema);

    const v0 = await loadIndicatorAreas(api, id);

    expectSameAreas(
      v0,
      interim.filter(({ displayGroup }) => SHOWN.includes(displayGroup)),
    );
  });

  it.each(SHORT_IDS)(
    "names each local authority's region as the interim route does for indicator %i",
    async (id) => {
      const query = 'displayGroup=Local%20authorities&parentType=Regions%20(statistical)';
      const interim = await api.get(
        `/api/indicators/${id}/areas?${query}`,
        areaDisplayGroupListSchema,
      );

      const v0 = await loadIndicatorAreas(api, id, {
        displayGroup: 'Local authorities',
        parentType: 'Regions (statistical)',
      });

      expectSameAreas(v0, interim);
    },
  );

  it.each([
    [241, 'north'],
    [241, 'shire'],
    [108, 'bury'],
    [92443, 'lon'],
  ])('finds the areas the interim route finds for indicator %i and %s', async (id, search) => {
    const interim = await api.get(
      `/api/indicators/${id}/areas?q=${encodeURIComponent(search)}`,
      areaDisplayGroupListSchema,
    );

    const v0 = await loadIndicatorAreas(api, id, { search });

    expectSameAreas(
      v0,
      interim.filter(({ displayGroup }) => SHOWN.includes(displayGroup)),
    );
  });

  it('keeps the first areas of each group by name', async () => {
    const all = await loadIndicatorAreas(api, 241);

    const limited = await loadIndicatorAreas(api, 241, { limit: 5 });

    expect(limited).toEqual(all.map((group) => ({ ...group, areas: group.areas.slice(0, 5) })));
  });
});

describe('loadAreasByCode', () => {
  it.each(SHORT_IDS)(
    'names, files and places areas as the interim lookup does, for indicator %i',
    async (id) => {
      const groups = await api.get(`/api/indicators/${id}/areas`, areaDisplayGroupListSchema);
      // The interim lookup takes 20 codes at most.
      const codes = groups
        .flatMap(({ areas }) => areas.slice(0, 4).map(({ code }) => code))
        .slice(0, 20);
      const query = codes.map((code) => `areaCode=${encodeURIComponent(code)}`).join('&');
      const [lookedUp, parents] = await Promise.all([
        api.get(`/api/areas/lookup?${query}`, areaLookupListSchema),
        api.get(
          `/api/areas/parents?${query}&parentType=${encodeURIComponent('Regions (statistical)')}`,
          areaParentListSchema,
        ),
      ]);
      const regionOf = new Map(
        parents.map(({ code, parentCode, parentName }) => [
          code,
          { code: parentCode, name: parentName },
        ]),
      );

      const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code);

      const v0 = await loadAreasByCode(api, codes);

      expect(v0.sort(byCode)).toEqual(
        lookedUp.sort(byCode).map(({ code, name, areaType, displayGroup }) => ({
          code,
          name,
          level: displayGroup ?? areaType,
          region: regionOf.get(code) ?? null,
        })),
      );
    },
  );
});
