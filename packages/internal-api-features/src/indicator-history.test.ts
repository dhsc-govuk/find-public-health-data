import { TEAM_IDS } from '@fphd/auth';
import { request } from '@fphd/express/testing';
import type { Express } from 'express';
import { describe, expect, it } from 'vitest';

import { indicatorHistorySchema } from './contract.ts';
import { indicatorHistoryRouter } from './indicator-history.ts';
import type { IndicatorHistoryRow } from './indicator-history-repository.ts';
import type { IndicatorAccessRow } from './indicator-list-repository.ts';
import type { InternalIndicatorRepository } from './repositories.ts';
import {
  createRouterTestApp,
  TEST_TEAM_ID,
  TEST_USER_ID,
  testAuthenticator,
  testAuthorization,
} from './testing.ts';

const ID = '00000000-0000-7000-8000-000000000001';
const path = `/api/internal/indicators/${ID}/history`;

/** What the guard reads of the indicator: in the test team, with someone else reviewing it. */
const access: IndicatorAccessRow = {
  teamId: TEST_TEAM_ID,
  draftReviewers: [{ id: '00000000-0000-7000-8000-0000000000a1', name: 'Jamie Evans' }],
};

const found: IndicatorHistoryRow = {
  versions: [
    {
      createdAt: '2026-06-01T09:00:00.123456+00:00',
      createdBy: 'Sam Taylor',
      publishedAt: null,
    },
  ],
  submissions: [
    {
      versionId: '00000000-0000-7000-8000-0000000000d1',
      status: 'in_review',
      previousStatus: null,
      submittedAt: '2026-06-02T09:00:00+00:00',
      submittedBy: 'Sam Taylor',
      endedAt: null,
      endedBy: null,
      revisionResponse: null,
      updateChanges: null,
      updateDecision: null,
      updateDecidedBy: null,
      updateDecidedAt: null,
      responses: [],
    },
  ],
  assignments: [
    {
      at: '2026-06-02T10:00:00+00:00',
      by: 'Avery Clarke',
      reviewers: ['Jamie Evans'],
    },
  ],
  scheduling: [],
  updates: [],
  saves: [],
};

type Indicators = Pick<InternalIndicatorRepository, 'findHistory'>;

function createTestApp(
  findAccess: () => Promise<IndicatorAccessRow | undefined> = async () => access,
  findHistory: Indicators['findHistory'] = async () => found,
): Express {
  return createRouterTestApp(
    indicatorHistoryRouter({ findAccess, findHistory }, testAuthenticator),
  );
}

const asManager = () => testAuthorization(['imrg-manager'], []);

describe('GET /api/internal/indicators/:id/history', () => {
  it('serves the entries newest first, as the contract gives them', async () => {
    const response = await request(createTestApp())
      .get(path)
      .set('Authorization', await asManager());

    expect(response.status).toBe(200);
    expect(indicatorHistorySchema.safeParse(response.body).success).toBe(true);
    expect(response.body).toEqual({
      entries: [
        {
          kind: 'reviewers_assigned',
          at: '2026-06-02T10:00:00.000Z',
          by: 'Avery Clarke',
          reviewers: ['Jamie Evans'],
          isUpdate: false,
        },
        { kind: 'submitted', at: '2026-06-02T09:00:00.000Z', by: 'Sam Taylor' },
        { kind: 'created', at: '2026-06-01T09:00:00.123Z', by: 'Sam Taylor' },
      ],
    });
  });

  it.each([
    ['an admin', ['core-admin'], []],
    ['a publisher in its team', ['data-publisher'], [TEST_TEAM_ID]],
  ])('serves %s', async (_, roles, teams) => {
    const response = await request(createTestApp())
      .get(path)
      .set('Authorization', await testAuthorization(roles, teams));

    expect(response.status).toBe(200);
  });

  it('serves a reviewer assigned to the indicator', async () => {
    const assigned = { ...access, draftReviewers: [{ id: TEST_USER_ID, name: 'Sam Taylor' }] };
    const response = await request(createTestApp(async () => assigned))
      .get(path)
      .set('Authorization', await testAuthorization(['imrg-reviewer'], []));

    expect(response.status).toBe(200);
  });

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get(path);

    expect(response.status).toBe(401);
  });

  it.each([
    ['a publisher in another team', ['data-publisher'], [TEAM_IDS.teamB]],
    ['a reviewer not assigned to it', ['imrg-reviewer'], []],
  ])('answers %s as if it did not exist', async (_, roles, teams) => {
    const response = await request(createTestApp())
      .get(path)
      .set('Authorization', await testAuthorization(roles, teams));

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('answers 400 for an id that is not one', async () => {
    const response = await request(createTestApp())
      .get('/api/internal/indicators/not-an-id/history')
      .set('Authorization', await asManager());

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it('answers 404 for an indicator that does not exist', async () => {
    const response = await request(createTestApp(async () => undefined))
      .get(path)
      .set('Authorization', await asManager());

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });
});
