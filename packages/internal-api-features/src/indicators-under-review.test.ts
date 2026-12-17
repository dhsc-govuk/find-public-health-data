import { TEAM_IDS } from '@fphd/auth';
import { request } from '@fphd/express/testing';
import type { Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import {
  indicatorsScheduledSchema,
  indicatorsToReviewSchema,
  indicatorsUnderReviewSchema,
  updatesAwaitingDecisionSchema,
} from './contract.ts';
import type { IndicatorAdminListRow } from './indicator-list-repository.ts';
import { internalIndicatorsUnderReviewRouter } from './indicators-under-review.ts';
import type { InternalIndicatorRepository } from './repositories.ts';
import {
  createRouterTestApp,
  TEST_USER_ID,
  testAuthenticator,
  testAuthorization,
} from './testing.ts';

const path = '/api/internal/indicators-under-review';
const toReviewPath = '/api/internal/indicators-to-review';
const scheduledPath = '/api/internal/indicators-scheduled';
const awaitingPath = '/api/internal/updates-awaiting-decision';

const row: IndicatorAdminListRow = {
  id: '00000000-0000-7000-8000-000000000001',
  name: 'Life expectancy at birth',
  teamId: TEAM_IDS.teamA,
  teamName: 'Team A',
  createdBy: 'Sam Taylor',
  updatedAt: new Date('2026-08-04T10:00:00.000Z'),
  lastEditedBy: 'Sam Taylor',
  indicatorStatus: 'new',
  draftStatus: 'draft',
  draftLocked: true,
  draftSubmissionStatus: 'submitted',
  draftResponseKind: null,
  draftUpdateDecision: null,
  draftReviewers: [],
  draftScheduledPublishAt: null,
  draftFastTracked: false,
  publishedAt: null,
};

const inReview: IndicatorAdminListRow = {
  ...row,
  id: '00000000-0000-7000-8000-000000000002',
  draftSubmissionStatus: 'in_review',
  draftReviewers: [{ id: '00000000-0000-7000-8000-0000000000a1', name: 'Jamie Evans' }],
};

const scheduled: IndicatorAdminListRow = {
  ...inReview,
  id: '00000000-0000-7000-8000-000000000003',
  draftStatus: 'scheduled',
  draftSubmissionStatus: 'approved',
  draftResponseKind: 'approved',
  draftUpdateDecision: null,
};

const awaitingDecision: IndicatorAdminListRow = {
  ...row,
  id: '00000000-0000-7000-8000-000000000004',
  indicatorStatus: 'live',
};

function createTestApp(
  listUnderReview: InternalIndicatorRepository['listUnderReview'] = vi
    .fn()
    .mockResolvedValue({ unassigned: [row], assigned: [inReview] }),
  listToReview: InternalIndicatorRepository['listToReview'] = vi.fn().mockResolvedValue([inReview]),
  listScheduled: InternalIndicatorRepository['listScheduled'] = vi
    .fn()
    .mockResolvedValue([scheduled]),
  listAwaitingDecision: InternalIndicatorRepository['listAwaitingDecision'] = vi
    .fn()
    .mockResolvedValue([awaitingDecision]),
): Express {
  return createRouterTestApp(
    internalIndicatorsUnderReviewRouter(
      { listUnderReview, listToReview, listScheduled, listAwaitingDecision },
      testAuthenticator,
    ),
  );
}

function managerAuthorization() {
  return testAuthorization(['imrg-manager'], []);
}

describe('GET /api/internal/indicators-under-review', () => {
  it('answers both tables in the shape the contract describes', async () => {
    const response = await request(createTestApp())
      .get(path)
      .set('Authorization', await managerAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      unassigned: [{ ...row, updatedAt: '2026-08-04T10:00:00.000Z' }],
      assigned: [{ ...inReview, updatedAt: '2026-08-04T10:00:00.000Z' }],
    });
    expect(indicatorsUnderReviewSchema.safeParse(response.body).success).toBe(true);
  });

  it("lists the indicators the manager's scope lets them see", async () => {
    const listUnderReview = vi.fn().mockResolvedValue({ unassigned: [], assigned: [] });

    await request(createTestApp(listUnderReview))
      .get(path)
      .set('Authorization', await managerAuthorization());

    expect(listUnderReview).toHaveBeenCalledWith({ all: true }, undefined, {
      unassigned: undefined,
      assigned: undefined,
    });
  });

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get(path);

    expect(response.status).toBe(401);
  });

  it.each([
    ['a publisher', ['data-publisher']],
    ['an admin', ['core-admin']],
    ['a reviewer', ['imrg-reviewer']],
  ])('rejects %s', async (_, roles) => {
    const response = await request(createTestApp())
      .get(path)
      .set('Authorization', await testAuthorization(roles));

    expect(response.status).toBe(403);
  });
});

describe('GET /api/internal/indicators-to-review', () => {
  function reviewerAuthorization() {
    return testAuthorization(['imrg-reviewer'], []);
  }

  it('answers the list in the shape the contract describes', async () => {
    const response = await request(createTestApp())
      .get(toReviewPath)
      .set('Authorization', await reviewerAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      indicators: [{ ...inReview, updatedAt: '2026-08-04T10:00:00.000Z' }],
    });
    expect(indicatorsToReviewSchema.safeParse(response.body).success).toBe(true);
  });

  it('lists the indicators assigned to the signed-in reviewer', async () => {
    const listToReview = vi.fn().mockResolvedValue([]);

    await request(createTestApp(undefined, listToReview))
      .get(toReviewPath)
      .set('Authorization', await testAuthorization(['data-publisher', 'imrg-reviewer']));

    expect(listToReview).toHaveBeenCalledWith(TEST_USER_ID, undefined, undefined);
  });

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get(toReviewPath);

    expect(response.status).toBe(401);
  });

  it.each([
    ['a publisher', ['data-publisher']],
    ['an admin', ['core-admin']],
    ['an IMRG manager', ['imrg-manager']],
  ])('rejects %s', async (_, roles) => {
    const response = await request(createTestApp())
      .get(toReviewPath)
      .set('Authorization', await testAuthorization(roles));

    expect(response.status).toBe(403);
  });
});

describe('GET /api/internal/indicators-scheduled', () => {
  function adminAuthorization() {
    return testAuthorization(['core-admin'], []);
  }

  it('answers the list in the shape the contract describes', async () => {
    const response = await request(createTestApp())
      .get(scheduledPath)
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      indicators: [{ ...scheduled, updatedAt: '2026-08-04T10:00:00.000Z' }],
    });
    expect(indicatorsScheduledSchema.safeParse(response.body).success).toBe(true);
  });

  it("lists the indicators the admin's scope lets them see", async () => {
    const listScheduled = vi.fn().mockResolvedValue([]);

    await request(createTestApp(undefined, undefined, listScheduled))
      .get(scheduledPath)
      .set('Authorization', await adminAuthorization());

    expect(listScheduled).toHaveBeenCalledWith({ all: true }, undefined, undefined);
  });

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get(scheduledPath);

    expect(response.status).toBe(401);
  });

  it.each([
    ['a publisher', ['data-publisher']],
    ['the IMRG manager', ['imrg-manager']],
    ['a reviewer', ['imrg-reviewer']],
  ])('rejects %s', async (_, roles) => {
    const response = await request(createTestApp())
      .get(scheduledPath)
      .set('Authorization', await testAuthorization(roles));

    expect(response.status).toBe(403);
  });
});

describe('GET /api/internal/updates-awaiting-decision', () => {
  function adminAuthorization() {
    return testAuthorization(['core-admin'], []);
  }

  it('answers the list in the shape the contract describes', async () => {
    const response = await request(createTestApp())
      .get(awaitingPath)
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      indicators: [{ ...awaitingDecision, updatedAt: '2026-08-04T10:00:00.000Z' }],
    });
    expect(updatesAwaitingDecisionSchema.safeParse(response.body).success).toBe(true);
  });

  it("lists the updates the admin's scope lets them see", async () => {
    const listAwaitingDecision = vi.fn().mockResolvedValue([]);

    await request(createTestApp(undefined, undefined, undefined, listAwaitingDecision))
      .get(awaitingPath)
      .set('Authorization', await adminAuthorization());

    expect(listAwaitingDecision).toHaveBeenCalledWith({ all: true }, undefined, undefined);
  });

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get(awaitingPath);

    expect(response.status).toBe(401);
  });

  it.each([
    ['a publisher', ['data-publisher']],
    ['the IMRG manager', ['imrg-manager']],
    ['a reviewer', ['imrg-reviewer']],
  ])('rejects %s', async (_, roles) => {
    const response = await request(createTestApp())
      .get(awaitingPath)
      .set('Authorization', await testAuthorization(roles));

    expect(response.status).toBe(403);
  });
});

const ALL_ROLES = ['imrg-manager', 'imrg-reviewer', 'core-admin'];

function queues() {
  const lists = {
    listUnderReview: vi.fn().mockResolvedValue({ unassigned: [], assigned: [] }),
    listToReview: vi.fn().mockResolvedValue([]),
    listScheduled: vi.fn().mockResolvedValue([]),
    listAwaitingDecision: vi.fn().mockResolvedValue([]),
  };
  const app = createTestApp(
    lists.listUnderReview,
    lists.listToReview,
    lists.listScheduled,
    lists.listAwaitingDecision,
  );
  return { app, lists };
}

describe('the search on each queue', () => {
  it.each([
    [path, 'listUnderReview'],
    [toReviewPath, 'listToReview'],
    [scheduledPath, 'listScheduled'],
    [awaitingPath, 'listAwaitingDecision'],
  ] as const)('%s lists the indicators matching a search', async (queuePath, list) => {
    const { app, lists } = queues();

    const response = await request(app)
      .get(`${queuePath}?search=%20life%20expectancy%20`)
      .set('Authorization', await testAuthorization(ALL_ROLES, []));

    expect(response.status).toBe(200);
    expect(lists[list]).toHaveBeenCalledWith(
      expect.anything(),
      'life expectancy',
      list === 'listUnderReview' ? { unassigned: undefined, assigned: undefined } : undefined,
    );
  });

  it.each([path, toReviewPath, scheduledPath, awaitingPath])(
    '%s rejects a search given twice',
    async (queuePath) => {
      const { app, lists } = queues();

      const response = await request(app)
        .get(`${queuePath}?search=a&search=b`)
        .set('Authorization', await testAuthorization(ALL_ROLES, []));

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: 'invalid_search' });
      expect(Object.values(lists).flatMap((list) => list.mock.calls)).toEqual([]);
    },
  );
});

describe('the sort on each queue', () => {
  it('sorts the unassigned and assigned lists apart', async () => {
    const { app, lists } = queues();

    const response = await request(app)
      .get(`${path}?unassigned_sort=pubdate&assigned_sort=name_desc`)
      .set('Authorization', await testAuthorization(ALL_ROLES, []));

    expect(response.status).toBe(200);
    expect(lists.listUnderReview).toHaveBeenCalledWith(expect.anything(), undefined, {
      unassigned: { column: 'pubdate', descending: false },
      assigned: { column: 'name', descending: true },
    });
  });

  it("sorts the assigned list and the reviewer's list by their reviewers", async () => {
    const { app, lists } = queues();
    const authorization = await testAuthorization(ALL_ROLES, []);

    const assigned = await request(app)
      .get(`${path}?assigned_sort=reviewer`)
      .set('Authorization', authorization);
    const toReview = await request(app)
      .get(`${toReviewPath}?sort=reviewer_desc`)
      .set('Authorization', authorization);

    expect([assigned.status, toReview.status]).toEqual([200, 200]);
    expect(lists.listUnderReview).toHaveBeenCalledWith(expect.anything(), undefined, {
      unassigned: undefined,
      assigned: { column: 'reviewer', descending: false },
    });
    expect(lists.listToReview).toHaveBeenCalledWith(expect.anything(), undefined, {
      column: 'reviewer',
      descending: true,
    });
  });

  it.each([
    [toReviewPath, 'listToReview'],
    [scheduledPath, 'listScheduled'],
    [awaitingPath, 'listAwaitingDecision'],
  ] as const)('%s lists the indicators in the sort asked for', async (queuePath, list) => {
    const { app, lists } = queues();

    const response = await request(app)
      .get(`${queuePath}?sort=edited_desc`)
      .set('Authorization', await testAuthorization(ALL_ROLES, []));

    expect(response.status).toBe(200);
    expect(lists[list]).toHaveBeenCalledWith(expect.anything(), undefined, {
      column: 'edited',
      descending: true,
    });
  });

  it.each([
    `${path}?unassigned_sort=colour`,
    `${path}?assigned_sort=name&assigned_sort=team`,
    `${toReviewPath}?sort=colour`,
    `${scheduledPath}?sort=name_asc`,
    `${awaitingPath}?sort=`,
    // Reviewers sort only the lists that show them.
    `${path}?unassigned_sort=reviewer`,
    `${scheduledPath}?sort=reviewer`,
    `${awaitingPath}?sort=reviewer_desc`,
  ])('rejects %s as a bad request', async (queuePath) => {
    const { app, lists } = queues();

    const response = await request(app)
      .get(queuePath)
      .set('Authorization', await testAuthorization(ALL_ROLES, []));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_sort' });
    expect(Object.values(lists).flatMap((list) => list.mock.calls)).toEqual([]);
  });
});
