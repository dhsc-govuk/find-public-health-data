import { createRepositories } from '@fphd/db';
import { apiLogin, createTestDb, type TestDb } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import { publicApiRoutes } from '@fphd/public-api-features';
import { indicatorListResponseSchema } from '@fphd/public-api-features/contract';
import { createFakeApiClient } from '@fphd/web-server/testing';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { findIndicators } from './v0-indicators.ts';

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

describe('findIndicators', () => {
  // The interim search matches names alone. v0 matches as the search page does, so it can also
  // find indicators by their topics and classifications.
  it.each(['diabetes', 'smoking', 'mortality', 'life expectancy', 'admissions', '108', 'zzz'])(
    'finds what the interim search finds for %s, in the same order',
    async (query) => {
      const interim = await api.get(
        `/api/indicators?q=${encodeURIComponent(query)}&limit=20`,
        indicatorListResponseSchema,
      );
      const interimIds = new Set(interim.indicators.map(({ shortId }) => shortId));

      const found = await findIndicators(api, query);

      expect(found.filter(({ shortId }) => interimIds.has(shortId))).toEqual(interim.indicators);
    },
  );
});
