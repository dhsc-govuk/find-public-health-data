import { request } from '@fphd/express/testing';
import type { Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { dataTableReferenceRowsSchema } from '../contract.ts';
import {
  createFakeInternalRepositories,
  createRouterTestApp,
  testAuthenticator,
  testAuthorization,
} from '../testing.ts';
import { dataTableReferenceRouter } from './data-table-reference.ts';

const rows = [
  ['E92000001', 'England', 'England'],
  ['E08000035', 'Leeds', 'Metropolitan Districts'],
];

function createTestApp(listReferenceData = vi.fn().mockResolvedValue(rows)): Express {
  const repositories = createFakeInternalRepositories({ dataUploads: { listReferenceData } });

  return createRouterTestApp(dataTableReferenceRouter(repositories.dataUploads, testAuthenticator));
}

describe('GET /api/internal/data-table-reference/:list', () => {
  it('answers with the rows of the list named, in the shape the contract describes', async () => {
    const listReferenceData = vi.fn().mockResolvedValue(rows);

    const response = await request(createTestApp(listReferenceData))
      .get('/api/internal/data-table-reference/areas')
      .set('Authorization', await testAuthorization(['data-publisher']));

    expect(response.status).toBe(200);
    expect(response.body).toEqual(rows);
    expect(dataTableReferenceRowsSchema.safeParse(response.body).success).toBe(true);
    expect(listReferenceData).toHaveBeenCalledWith('areas');
  });

  it('answers 404 for a list there is none of, without reading', async () => {
    const listReferenceData = vi.fn();

    const response = await request(createTestApp(listReferenceData))
      .get('/api/internal/data-table-reference/teams')
      .set('Authorization', await testAuthorization(['data-publisher']));

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
    expect(listReferenceData).not.toHaveBeenCalled();
  });

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get('/api/internal/data-table-reference/ages');

    expect(response.status).toBe(401);
  });

  it('rejects a signed-in non-publisher', async () => {
    const response = await request(createTestApp())
      .get('/api/internal/data-table-reference/ages')
      .set('Authorization', await testAuthorization([]));

    expect(response.status).toBe(403);
  });
});
