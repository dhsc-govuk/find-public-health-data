import { createRepositories } from '@fphd/db';
import { apiLogin, createTestDb, type TestDb } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import { publicApiRoutes } from '@fphd/public-api-features';
import {
  areaDisplayGroupListSchema,
  type IndicatorAreaData,
  indicatorAreaDataListSchema,
} from '@fphd/public-api-features/contract';
import { v0AreaTypeListSchema, v0IndicatorSchema } from '@fphd/public-api-features/v0/contract';
import { createFakeApiClient } from '@fphd/web-server/testing';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { areaTypeLabel } from '../geography/groups.ts';
import { loadAreaData, loadYearOfData } from './area-data.ts';
import { DISPLAY_GROUP_OF } from './v0-areas.ts';

// Every seeded indicator, with England, a region, unitary authorities and a code no area has.
const SHORT_IDS = [
  108, 241, 30309, 40501, 92026, 92031, 92033, 92443, 92708, 93279, 93622, 93861, 93995, 94194,
];
const AREAS = ['E92000001', 'E12000001', 'E06000001', 'E06000047', 'E10000003', 'X99999999'];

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

/**
 * Observations as both routes give them, in one order, where they differ only in ways the page
 * doesn't see:
 * - The interim route's types carry the `[id]` the export adds to tell duplicate names apart,
 *   where v0 adds the scheme's slug, and only to names two schemes share.
 * - The interim route classes breakdowns as the database does, where the page treats every one but
 *   sex and age as an inequality.
 * - v0 places a value by its position in its dimension's list, not by its stored sort order, so
 *   only the order compares.
 * - A note's category is its code in v0. The page shows only its text.
 */
function comparable(areas: IndicatorAreaData[]) {
  const typeOf = (type: string) => type.replace(/\s*(\[\d+\]|\([a-z0-9-]+\))$/, '');
  const orders = new Map<string, Map<string, number>>();
  for (const { observations } of areas) {
    for (const { dimensions } of observations) {
      for (const { type, value, sortOrder } of dimensions) {
        const values = orders.get(typeOf(type)) ?? new Map<string, number>();
        values.set(value, sortOrder);
        orders.set(typeOf(type), values);
      }
    }
  }
  const rank = (type: string, value: string) =>
    [...(orders.get(type) ?? [])].sort(([, a], [, b]) => a - b).findIndex(([v]) => v === value);
  return areas.map(({ areaCode, areaName, observations }) => ({
    areaCode,
    areaName,
    observations: observations
      .map(({ dimensions, notes, ...observation }) => ({
        ...observation,
        notes: notes.map(({ text }) => text),
        dimensions: dimensions.map(({ type, value, sortOrder, ...dimension }) => ({
          ...dimension,
          type: typeOf(type),
          value,
          dimensionClass: type === 'Sex' || type === 'Age' ? 'core' : 'inequality',
          order: rank(typeOf(type), value),
          // A decile's sort order is its number, which the page shows.
          ...(type.includes('deprivation deciles') ? { sortOrder } : {}),
        })),
      }))
      .map((observation) => JSON.stringify(observation))
      .sort(),
  }));
}

describe('loadAreaData', () => {
  it.each(SHORT_IDS)('gives indicator %i the observations the interim route gives', async (id) => {
    const interim = await api.get(
      `/api/indicators/${id}/data?${AREAS.map((code) => `areaCode=${code}`).join('&')}`,
      indicatorAreaDataListSchema,
    );

    const v0 = await loadAreaData(api, id, AREAS);

    expect(comparable(v0)).toEqual(comparable(interim));
  });
});

describe('loadYearOfData', () => {
  it.each([108, 241, 92443, 93861])(
    "gives indicator %i's latest year as the interim all-areas download read it",
    async (id) => {
      const { periods } = await api.get(`/v0/indicators/${id}`, v0IndicatorSchema);
      const year = Number(periods.latest?.toDate.slice(0, 4));
      const groups = await api.get(
        `/api/indicators/${id}/areas?scope=all-data`,
        areaDisplayGroupListSchema,
      );
      const groupOf = new Map<string, string>();
      for (const { displayGroup, areas } of groups) {
        for (const { code } of areas) if (!groupOf.has(code)) groupOf.set(code, displayGroup);
      }
      const codes = [...groupOf.keys()];
      const interim: IndicatorAreaData[] = [];
      for (let offset = 0; offset < codes.length; offset += 20) {
        const batch = codes.slice(offset, offset + 20);
        interim.push(
          ...(await api.get(
            `/api/indicators/${id}/data?${batch.map((code) => `areaCode=${code}`).join('&')}`,
            indicatorAreaDataListSchema,
          )),
        );
      }
      const inYear = interim
        .map((area) => ({
          ...area,
          observations: area.observations.filter(({ toDate }) => toDate.startsWith(`${year}`)),
        }))
        .filter(({ observations }) => observations.length > 0);
      const byCode = (a: IndicatorAreaData, b: IndicatorAreaData) =>
        a.areaCode.localeCompare(b.areaCode);

      const v0 = await loadYearOfData(api, id, year);

      expect(comparable([...v0.data].sort(byCode))).toEqual(comparable(inYear.sort(byCode)));
      const types = await api.get(
        `/v0/area-types?slug=${[...new Set(v0.areaTypes.values())].join(',')}`,
        v0AreaTypeListSchema,
      );
      const typeNames = new Map(types.map(({ slug, name }) => [slug, name]));
      for (const { areaCode } of v0.data) {
        const type = v0.areaTypes.get(areaCode) ?? '';
        expect(
          areaTypeLabel(areaCode, DISPLAY_GROUP_OF[type] ?? typeNames.get(type)),
          areaCode,
        ).toBe(areaTypeLabel(areaCode, groupOf.get(areaCode)));
      }
    },
  );
});
