import { request } from '@fphd/express/testing';
import type { Logger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import type { Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { ANSWER_NOT_READ } from './contract.ts';
import { editVersion } from './edit-version.ts';
import type { IndicatorAdminDetailRow, IndicatorAdminRow } from './indicator-list-repository.ts';
import { INDICATORS_PAGE_SIZE, internalIndicatorsRouter } from './indicators.ts';
import type { RevisionRoundRow } from './revision-response-repository.ts';
import {
  createFakeInternalRepositories,
  createRouterTestApp,
  type FakeInternalRepositoryOverrides,
  handlerLogLines,
  inTestTeam,
  TEST_TEAM_ID,
  TEST_USER_ID,
  testActor,
  testAuthenticator,
  testAuthorization,
  unansweredDraft,
} from './testing.ts';

const TEAM_ID = TEST_TEAM_ID;
const OTHER_TEAM_ID = '00000000-0000-7000-8000-00000000000b';
// The id the name page minted for a new indicator.
const NEW_ID = '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b';

const DRAFT_UPDATED_AT = new Date('2026-01-01T00:00:00.000Z');

const row: IndicatorAdminRow = {
  id: '00000000-0000-7000-8000-000000000001',
  name: 'Life expectancy at birth',
  teamId: TEAM_ID,
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  indicatorStatus: 'live',
  draftStatus: null,
  draftLocked: false,
  draftSubmissionStatus: null,
  draftResponseKind: null,
  draftUpdateDecision: null,
  draftReviewers: [],
};

const nameVersion = editVersion({ name: 'Life expectancy at birth' });

const detailRow: IndicatorAdminDetailRow = {
  ...row,
  shortId: 90366,
  publishedSlug: 'life-expectancy-at-birth',
  draftSubmissionNumber: null,
  draftScheduledPublishAt: null,
  draftFastTrackReason: null,
  draftFirstSubmittedAt: null,
  draftResponse: null,
  draftUpdatedAt: null,
  draftSubmissionsWithdrawn: true,
};

const OTHER_REVIEWER_ID = '00000000-0000-7000-8000-0000000000a1';

/** A submitted draft of another team's indicator, in review with the test user as a reviewer. */
const assignedToTestUser: IndicatorAdminDetailRow = {
  ...detailRow,
  teamId: OTHER_TEAM_ID,
  publishedSlug: null,
  indicatorStatus: 'new',
  draftStatus: 'draft',
  draftLocked: true,
  draftSubmissionStatus: 'in_review',
  draftSubmissionNumber: 1,
  draftReviewers: [{ id: TEST_USER_ID, name: 'Sam Taylor' }],
};

/** An IMRG reviewer who also publishes for a team other than the indicator's. */
function reviewerAuthorization() {
  return testAuthorization(['data-publisher', 'imrg-reviewer'], [TEAM_ID]);
}

// Inside `createApiApp`, whose request logging gives the handlers their `request.log`.
function createTestApp(
  overrides: FakeInternalRepositoryOverrides['indicators'] = {},
  logger?: Logger,
): Express {
  const repositories = createFakeInternalRepositories({
    indicators: { ...inTestTeam, ...overrides },
  });

  return createRouterTestApp(
    internalIndicatorsRouter(repositories.indicators, testAuthenticator),
    logger,
  );
}

function publisherAuthorization(roles: readonly string[] = ['data-publisher']) {
  return testAuthorization(roles, [TEAM_ID]);
}

describe('GET /api/internal/indicators', () => {
  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get('/api/internal/indicators');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects a signed-in user who holds none of the four internal roles', async () => {
    const response = await request(createTestApp())
      .get('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization([]));

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it('serves the first page by default, with ISO timestamps and the page size used', async () => {
    const listRow = {
      ...row,
      teamName: 'Team A',
      createdBy: 'Alex Morgan',
      lastEditedBy: null,
      draftScheduledPublishAt: null,
      draftFastTracked: false,
      publishedAt: new Date('2025-05-14T09:30:00.000Z'),
    };
    const listPage = vi.fn().mockResolvedValue({ indicators: [listRow], total: 23 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(
      1,
      INDICATORS_PAGE_SIZE,
      { all: true },
      undefined,
      undefined,
    );
    expect(response.body).toEqual({
      indicators: [
        {
          id: row.id,
          name: 'Life expectancy at birth',
          teamId: TEAM_ID,
          teamName: 'Team A',
          createdBy: 'Alex Morgan',
          updatedAt: '2026-01-02T00:00:00.000Z',
          lastEditedBy: null,
          indicatorStatus: 'live',
          draftStatus: null,
          draftLocked: false,
          draftSubmissionStatus: null,
          draftResponseKind: null,
          draftUpdateDecision: null,
          draftReviewers: [],
          draftScheduledPublishAt: null,
          draftFastTracked: false,
          publishedAt: '2025-05-14T09:30:00.000Z',
        },
      ],
      page: 1,
      pageSize: INDICATORS_PAGE_SIZE,
      total: 23,
    });
  });

  it('serves the page asked for', async () => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 23 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators?page=3')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(
      3,
      INDICATORS_PAGE_SIZE,
      expect.anything(),
      undefined,
      undefined,
    );
    expect(response.body).toMatchObject({ indicators: [], page: 3, total: 23 });
  });

  it.each([
    ['an admin', ['core-admin'], { all: true }],
    ['an IMRG manager', ['imrg-manager'], { all: true }],
    ['a publisher', ['data-publisher'], { all: true }],
    ['an IMRG reviewer', ['imrg-reviewer'], { all: false, teamIds: [] }],
  ])('lists for %s the indicators their roles let them see', async (_who, roles, scope) => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 0 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators')
      .set('Authorization', await testAuthorization(roles, [TEAM_ID]));

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(1, INDICATORS_PAGE_SIZE, scope, undefined, undefined);
  });

  it("lists only a publisher's own teams when asked, though they manage IMRG", async () => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 0 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators?teams=own')
      .set('Authorization', await testAuthorization(['data-publisher', 'imrg-manager'], [TEAM_ID]));

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(
      1,
      INDICATORS_PAGE_SIZE,
      { all: false, teamIds: [TEAM_ID] },
      undefined,
      undefined,
    );
  });

  it("lists only other teams' indicators for a publisher when asked", async () => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 0 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators?teams=other')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(
      1,
      INDICATORS_PAGE_SIZE,
      { all: true, exceptTeamIds: [TEAM_ID] },
      undefined,
      undefined,
    );
  });

  it("lists other teams' indicators without their reviewers, and the user's own teams' with them", async () => {
    const reviewers = [{ id: OTHER_REVIEWER_ID, name: 'Jamie Evans' }];
    const ownRow = { ...row, teamName: 'Team A', createdBy: null, lastEditedBy: null };
    const listPage = vi.fn().mockResolvedValue({
      indicators: [
        { ...ownRow, draftReviewers: reviewers },
        { ...ownRow, teamId: OTHER_TEAM_ID, teamName: 'Team B', draftReviewers: reviewers },
      ],
      total: 2,
    });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization());

    expect(
      response.body.indicators.map(
        ({ draftReviewers }: { draftReviewers: unknown }) => draftReviewers,
      ),
    ).toEqual([reviewers, []]);
  });

  it("lists no other teams' indicators for an IMRG reviewer who doesn't publish", async () => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 0 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators?teams=other')
      .set('Authorization', await testAuthorization(['imrg-reviewer'], []));

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(
      1,
      INDICATORS_PAGE_SIZE,
      { all: false, teamIds: [] },
      undefined,
      undefined,
    );
  });

  it('lists the indicators matching a search, trimmed of spaces', async () => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 0 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators?search=%20life%20expectancy%20')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(
      1,
      INDICATORS_PAGE_SIZE,
      expect.anything(),
      'life expectancy',
      undefined,
    );
  });

  it('lists every indicator for a blank search', async () => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 0 });

    await request(createTestApp({ listPage }))
      .get('/api/internal/indicators?search=%20%20')
      .set('Authorization', await publisherAuthorization());

    expect(listPage).toHaveBeenCalledWith(
      1,
      INDICATORS_PAGE_SIZE,
      expect.anything(),
      undefined,
      undefined,
    );
  });

  it.each([
    ['longer than 200 characters', `search=${'a'.repeat(201)}`],
    ['given twice', 'search=a&search=b'],
  ])('rejects a search %s', async (_, query) => {
    const response = await request(createTestApp())
      .get(`/api/internal/indicators?${query}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_search' });
  });

  it('rejects a teams filter other than own or other as a bad request', async () => {
    const response = await request(createTestApp())
      .get('/api/internal/indicators?teams=all')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_teams' });
  });

  it.each(['0', '-1', '1.5', 'two', '1&page=2'])(
    'rejects a page of %s as a bad request',
    async (page) => {
      const response = await request(createTestApp())
        .get(`/api/internal/indicators?page=${page}`)
        .set('Authorization', await publisherAuthorization());

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: 'invalid_page' });
    },
  );

  it('lists the indicators in the sort asked for', async () => {
    const listPage = vi.fn().mockResolvedValue({ indicators: [], total: 0 });

    const response = await request(createTestApp({ listPage }))
      .get('/api/internal/indicators?sort=pubdate_desc')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(listPage).toHaveBeenCalledWith(1, INDICATORS_PAGE_SIZE, expect.anything(), undefined, {
      column: 'pubdate',
      descending: true,
    });
  });

  it.each(['colour', 'name_asc', 'name&sort=team', 'reviewer'])(
    'rejects a sort of %s as a bad request',
    async (sort) => {
      const listPage = vi.fn();

      const response = await request(createTestApp({ listPage }))
        .get(`/api/internal/indicators?sort=${sort}`)
        .set('Authorization', await publisherAuthorization());

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: 'invalid_sort' });
      expect(listPage).not.toHaveBeenCalled();
    },
  );
});

describe('GET /api/internal/indicators/:id', () => {
  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get(`/api/internal/indicators/${row.id}`);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects a signed-in user who holds none of the four internal roles', async () => {
    const response = await request(createTestApp())
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization([]));

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it('serves the indicator with its public identifiers and derived statuses', async () => {
    const findById = vi.fn().mockResolvedValue(detailRow);

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(findById).toHaveBeenCalledWith(row.id);
    expect(response.body).toEqual({
      id: row.id,
      shortId: 90366,
      name: 'Life expectancy at birth',
      teamId: TEAM_ID,
      publishedSlug: 'life-expectancy-at-birth',
      updatedAt: '2026-01-02T00:00:00.000Z',
      indicatorStatus: 'live',
      draftStatus: null,
      draftLocked: false,
      draftSubmissionStatus: null,
      draftResponseKind: null,
      draftUpdateDecision: null,
      draftReviewers: [],
      draftSubmissionNumber: null,
      draftScheduledPublishAt: null,
      draftFastTrackReason: null,
      draftFirstSubmittedAt: null,
      draftResponse: null,
      nameVersion,
      draftUpdatedAt: null,
      canDiscardDraft: false,
      actions: [],
    });
  });

  it('serves the publication date the draft asks for', async () => {
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      draftStatus: 'draft',
      draftScheduledPublishAt: new Date('2027-04-01T08:30:00.000Z'),
      draftFastTrackReason: null,
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(response.body.draftScheduledPublishAt).toBe('2027-04-01T08:30:00.000Z');
  });

  it("serves the reviewers of the draft's latest submission", async () => {
    const draftReviewers = [{ id: '00000000-0000-7000-8000-0000000000a1', name: 'Jamie Evans' }];
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftLocked: true,
      draftSubmissionStatus: 'in_review',
      draftReviewers,
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.body).toMatchObject({ draftReviewers });
  });

  it('offers an IMRG manager the assignment of reviewers to a submitted draft', async () => {
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftLocked: true,
      draftSubmissionStatus: 'submitted',
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await testAuthorization(['imrg-manager'], []));

    expect(response.status).toBe(200);
    expect(response.body.actions).toEqual(['assign_reviewers']);
  });

  it('serves whether the draft is locked and where its latest submission stands', async () => {
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftLocked: true,
      draftSubmissionStatus: 'submitted',
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.body).toMatchObject({ draftLocked: true, draftSubmissionStatus: 'submitted' });
  });

  it("offers the steps a publisher in the indicator's team may take now", async () => {
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftLocked: true,
      draftSubmissionStatus: 'submitted',
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.body.actions).toEqual(['withdraw']);
  });

  it('offers no step to a user who may see the indicator but not edit it', async () => {
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      indicatorStatus: 'new',
      draftStatus: 'draft',
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await testAuthorization(['core-admin']));

    expect(response.status).toBe(200);
    expect(response.body.actions).toEqual([]);
  });

  it("serves a publisher another team's indicator, offering no step", async () => {
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      teamId: OTHER_TEAM_ID,
      indicatorStatus: 'new',
      draftStatus: 'draft',
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: row.id, teamId: OTHER_TEAM_ID, actions: [] });
  });

  it("leaves the review out of another team's indicator for a publisher, keeping its statuses", async () => {
    const reviewed: IndicatorAdminDetailRow = {
      ...detailRow,
      teamId: OTHER_TEAM_ID,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftSubmissionStatus: 'changes_requested',
      draftResponseKind: 'minor_revisions',
      draftSubmissionNumber: 2,
      draftFirstSubmittedAt: new Date('2026-10-20T09:00:00.000Z'),
      draftUpdatedAt: DRAFT_UPDATED_AT,
      draftResponse: { kind: 'minor_revisions', flaggedTaskCount: 3 },
      draftReviewers: [{ id: OTHER_REVIEWER_ID, name: 'Jamie Evans' }],
    };
    const findById = vi.fn().mockResolvedValue(reviewed);

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      draftSubmissionStatus: 'changes_requested',
      draftResponseKind: 'minor_revisions',
      draftReviewers: [],
      draftResponse: null,
      draftSubmissionNumber: null,
      draftFirstSubmittedAt: null,
      draftUpdatedAt: null,
    });
  });

  it("keeps the review in another team's indicator for its assigned reviewer", async () => {
    const findById = vi.fn().mockResolvedValue(assignedToTestUser);

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await reviewerAuthorization());

    expect(response.body).toMatchObject({
      draftReviewers: [{ id: TEST_USER_ID, name: 'Sam Taylor' }],
      draftSubmissionNumber: 1,
    });
  });

  it.each([
    ['an admin', ['core-admin']],
    ['an IMRG manager', ['imrg-manager']],
  ])("serves %s any team's indicator", async (_who, roles) => {
    const findById = vi.fn().mockResolvedValue({ ...detailRow, teamId: OTHER_TEAM_ID });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await testAuthorization(roles));

    expect(response.status).toBe(200);
  });

  it("serves an IMRG reviewer another team's indicator assigned to them, offering the responses", async () => {
    const findById = vi.fn().mockResolvedValue(assignedToTestUser);

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await reviewerAuthorization());

    expect(response.status).toBe(200);
    expect(response.body.actions).toEqual(['give_feedback', 'request_changes', 'approve']);
  });

  it.each([
    ["a publisher in the indicator's team", ['data-publisher'], [TEAM_ID], true],
    ['a publisher in another team', ['data-publisher'], [OTHER_TEAM_ID], false],
    ['an admin', ['core-admin'], [], false],
    ['an IMRG manager', ['imrg-manager'], [], false],
  ])('says whether %s may discard the draft', async (_user, roles, teams, canDiscardDraft) => {
    const findById = vi.fn().mockResolvedValue({
      ...detailRow,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftUpdatedAt: DRAFT_UPDATED_AT,
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await testAuthorization(roles, teams));

    expect(response.status).toBe(200);
    expect(response.body.canDiscardDraft).toBe(canDiscardDraft);
  });

  it('answers 404 to an IMRG reviewer for an indicator assigned to someone else', async () => {
    const findById = vi.fn().mockResolvedValue({
      ...assignedToTestUser,
      draftReviewers: [{ id: OTHER_REVIEWER_ID, name: 'Jamie Evans' }],
    });

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await testAuthorization(['imrg-reviewer'], []));

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('answers 404 for an indicator that does not exist', async () => {
    const findById = vi.fn().mockResolvedValue(undefined);

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get('/api/internal/indicators/00000000-0000-7000-8000-000000000000')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('rejects an id that is not a UUID without asking the repository', async () => {
    const findById = vi.fn();

    const response = await request(createTestApp({ findAccess: findById, findById }))
      .get('/api/internal/indicators/108')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
    expect(findById).not.toHaveBeenCalled();
  });
});

describe('POST /api/internal/indicators', () => {
  const created = { ok: true, indicatorId: row.id, shortId: 90366, versionId: 'version-1' };
  const draftRow: IndicatorAdminDetailRow = {
    ...row,
    shortId: 90366,
    publishedSlug: null,
    indicatorStatus: 'new',
    draftStatus: 'draft',
    draftSubmissionNumber: null,
    draftScheduledPublishAt: null,
    draftFastTrackReason: null,
    draftFirstSubmittedAt: null,
    draftResponse: null,
    draftUpdatedAt: DRAFT_UPDATED_AT,
    draftSubmissionsWithdrawn: true,
  };

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp())
      .post('/api/internal/indicators')
      .send({ id: NEW_ID, name: 'A new indicator', teamId: TEAM_ID });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects a signed-in non-publisher', async () => {
    const response = await request(createTestApp())
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization([]))
      .send({ id: NEW_ID, name: 'A new indicator', teamId: TEAM_ID });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it('refuses a publisher in no team, who has nowhere to put an indicator', async () => {
    const createDraft = vi.fn();

    const response = await request(createTestApp({ createDraft }))
      .post('/api/internal/indicators')
      .set('Authorization', await testAuthorization(['data-publisher'], []))
      .send({ id: NEW_ID, name: 'A new indicator', teamId: TEAM_ID });

    expect(response.status).toBe(403);
    expect(createDraft).not.toHaveBeenCalled();
  });

  it.each([
    ['names no team', { name: 'A new indicator' }],
    ['names a team that is not a UUID', { name: 'A new indicator', teamId: 'team-a' }],
  ])('rejects a creation that %s, without creating anything', async (_case, body) => {
    const createDraft = vi.fn();

    const response = await request(createTestApp({ createDraft }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_team' });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('refuses a creation in a team the publisher is not in, without creating anything', async () => {
    const createDraft = vi.fn();

    const response = await request(createTestApp({ createDraft }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: 'A new indicator', teamId: OTHER_TEAM_ID });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('puts the draft in the team the publisher chose of theirs', async () => {
    const createDraft = vi.fn().mockResolvedValue(created);

    const response = await request(createTestApp({ createDraft, findById: async () => draftRow }))
      .post('/api/internal/indicators')
      .set('Authorization', await testAuthorization(['data-publisher'], [TEAM_ID, OTHER_TEAM_ID]))
      .send({ id: NEW_ID, name: 'Life expectancy at birth', teamId: OTHER_TEAM_ID });

    expect(response.status).toBe(201);
    expect(createDraft).toHaveBeenCalledWith(
      NEW_ID,
      { name: 'Life expectancy at birth' },
      testActor(response),
      OTHER_TEAM_ID,
    );
  });

  it('creates a draft for the signed-in publisher and serves it back', async () => {
    const createDraft = vi.fn().mockResolvedValue(created);
    const findById = vi.fn().mockResolvedValue(draftRow);

    const response = await request(createTestApp({ createDraft, findById }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: 'Life expectancy at birth', teamId: TEAM_ID });

    expect(response.status).toBe(201);
    expect(createDraft).toHaveBeenCalledWith(
      NEW_ID,
      { name: 'Life expectancy at birth' },
      testActor(response),
      TEAM_ID,
    );
    expect(response.body).toEqual({
      id: row.id,
      shortId: 90366,
      name: 'Life expectancy at birth',
      teamId: TEAM_ID,
      publishedSlug: null,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftLocked: false,
      draftSubmissionStatus: null,
      draftResponseKind: null,
      draftUpdateDecision: null,
      draftReviewers: [],
      updatedAt: '2026-01-02T00:00:00.000Z',
      draftSubmissionNumber: null,
      draftScheduledPublishAt: null,
      draftFastTrackReason: null,
      draftFirstSubmittedAt: null,
      draftResponse: null,
      nameVersion,
      draftUpdatedAt: DRAFT_UPDATED_AT.toISOString(),
      canDiscardDraft: true,
      actions: ['submit'],
    });
  });

  it('stores the name without its surrounding spaces', async () => {
    const createDraft = vi.fn().mockResolvedValue(created);

    const response = await request(createTestApp({ createDraft, findById: async () => draftRow }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: '  Life expectancy at birth  ', teamId: TEAM_ID });

    expect(createDraft).toHaveBeenCalledWith(
      NEW_ID,
      { name: 'Life expectancy at birth' },
      testActor(response),
      TEAM_ID,
    );
  });

  it('reports a name another indicator already holds against the field', async () => {
    const createDraft = vi.fn().mockResolvedValue({ ok: false, reason: 'slug_taken' });
    const findById = vi.fn();

    const response = await request(createTestApp({ createDraft, findById }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: 'Life expectancy at birth', teamId: TEAM_ID });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: 'slug_taken',
      fieldErrors: { name: 'An indicator with this name already exists' },
    });
    expect(findById).not.toHaveBeenCalled();
  });

  it('refuses a name the rules refuse, naming the field, without creating anything', async () => {
    const createDraft = vi.fn();

    const response = await request(createTestApp({ createDraft }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: '', teamId: TEAM_ID });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { name: 'Enter the name of the indicator' },
    });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('gives a written message to a name missing from the body', async () => {
    const createDraft = vi.fn();

    const response = await request(createTestApp({ createDraft }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, teamId: TEAM_ID });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { name: ANSWER_NOT_READ },
    });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('logs the creation under the request id, by the ids alone', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const createDraft = vi.fn().mockResolvedValue(created);

    const response = await request(
      createTestApp({ createDraft, findById: async () => draftRow }, logger),
    )
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: 'Life expectancy at birth', teamId: TEAM_ID });

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Indicator created',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        indicatorId: row.id,
        shortId: 90366,
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('Life expectancy');
    // Every line, the request line included, says who made the request by id.
    expect(lines).toContainEqual(expect.objectContaining({ res: expect.anything() }));
    expect(lines.map((line) => line.user)).toEqual(
      lines.map(() => expect.objectContaining({ id: TEST_USER_ID })),
    );
  });

  it.each([
    ['names no id', { name: 'A new indicator', teamId: TEAM_ID }],
    ['names an id that is not a UUID', { id: 'new', name: 'A new indicator', teamId: TEAM_ID }],
    [
      'names an id that is not a UUIDv7',
      { id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', name: 'A new indicator', teamId: TEAM_ID },
    ],
  ])('rejects a creation that %s, without creating anything', async (_case, body) => {
    const createDraft = vi.fn();

    const response = await request(createTestApp({ createDraft }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it('answers a repeat of a creation as the first, logging nothing', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const createDraft = vi.fn().mockResolvedValue({ ...created, repeated: true });
    const app = createTestApp({ createDraft, findById: async () => draftRow }, logger);

    const response = await request(app)
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: 'Life expectancy at birth', teamId: TEAM_ID });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ id: row.id, name: 'Life expectancy at birth' });
    expect(await handlerLogLines(lines)).toEqual([]);
  });

  it('answers 409 for an id another indicator holds, reading nothing back', async () => {
    const createDraft = vi.fn().mockResolvedValue({ ok: false, reason: 'id_taken' });
    const findById = vi.fn();

    const response = await request(createTestApp({ createDraft, findById }))
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: 'Life expectancy at birth', teamId: TEAM_ID });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'id_taken' });
    expect(findById).not.toHaveBeenCalled();
  });

  it('logs nothing when the name is taken', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');

    await request(
      createTestApp({ createDraft: async () => ({ ok: false, reason: 'slug_taken' }) }, logger),
    )
      .post('/api/internal/indicators')
      .set('Authorization', await publisherAuthorization())
      .send({ id: NEW_ID, name: 'Life expectancy at birth', teamId: TEAM_ID });

    expect(await handlerLogLines(lines)).toEqual([]);
  });
});

describe('PATCH /api/internal/indicators/:id', () => {
  const draftRow: IndicatorAdminDetailRow = {
    ...row,
    shortId: 90366,
    publishedSlug: null,
    indicatorStatus: 'new',
    draftStatus: 'draft',
    draftSubmissionNumber: null,
    draftScheduledPublishAt: null,
    draftFastTrackReason: null,
    draftFirstSubmittedAt: null,
    draftResponse: null,
    draftUpdatedAt: DRAFT_UPDATED_AT,
    draftSubmissionsWithdrawn: true,
  };
  const path = `/api/internal/indicators/${row.id}`;

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp())
      .patch(path)
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects an admin, who may see the indicator but not edit it', async () => {
    const response = await request(createTestApp())
      .patch(path)
      .set('Authorization', await publisherAuthorization(['core-admin']))
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it('renames the draft as the signed-in publisher and serves the indicator back', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const findById = vi.fn().mockResolvedValue({ ...draftRow, name: 'A better name' });

    const response = await request(createTestApp({ updateDraft, findById }))
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: '  A better name  ', version: nameVersion });

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalledWith(
      row.id,
      'name',
      { name: 'A better name' },
      {},
      testActor(response),
      { version: nameVersion, versionOf: expect.any(Function) },
    );
    expect(response.body).toEqual({
      id: row.id,
      shortId: 90366,
      name: 'A better name',
      teamId: TEAM_ID,
      publishedSlug: null,
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftLocked: false,
      draftSubmissionStatus: null,
      draftResponseKind: null,
      draftUpdateDecision: null,
      draftReviewers: [],
      updatedAt: '2026-01-02T00:00:00.000Z',
      draftSubmissionNumber: null,
      draftScheduledPublishAt: null,
      draftFastTrackReason: null,
      draftFirstSubmittedAt: null,
      draftResponse: null,
      nameVersion: editVersion({ name: 'A better name' }),
      draftUpdatedAt: DRAFT_UPDATED_AT.toISOString(),
      canDiscardDraft: true,
      actions: ['submit'],
    });
  });

  it("takes the version from the draft's name alone", async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });

    await request(createTestApp({ updateDraft, findById: async () => draftRow }))
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'A better name', version: nameVersion });

    const versionOf = updateDraft.mock.lastCall?.[5].versionOf;
    expect(versionOf({ ...unansweredDraft, name: 'Life expectancy at birth' })).toBe(nameVersion);
    expect(
      versionOf({ ...unansweredDraft, name: 'Life expectancy at birth', definition: 'Edited' }),
    ).toBe(nameVersion);
  });

  it('answers changed, with the version now, for a name changed since the page showed it', async () => {
    const findById = vi.fn();
    const version = editVersion({ name: 'Renamed since' });

    const response = await request(
      createTestApp({
        updateDraft: async () => ({ ok: false, reason: 'changed', version }),
        findById,
      }),
    )
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'changed', version });
    expect(findById).not.toHaveBeenCalled();
  });

  it.each([
    ['no version', { name: 'A better name' }],
    ['a version the API did not make', { name: 'A better name', version: 'stale' }],
  ])('refuses a rename with %s without renaming', async (_, body) => {
    const updateDraft = vi.fn();

    const response = await request(createTestApp({ updateDraft }))
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_version' });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('rejects an id that is not a UUID without touching the repository', async () => {
    const updateDraft = vi.fn();

    const response = await request(createTestApp({ updateDraft }))
      .patch('/api/internal/indicators/108')
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('refuses a name the rules refuse, naming the field, without renaming', async () => {
    const updateDraft = vi.fn();

    const response = await request(createTestApp({ updateDraft, findById: async () => draftRow }))
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: '  ', version: nameVersion });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { name: 'Enter the name of the indicator' },
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it.each([
    ['no indicator', undefined],
    ['no draft', detailRow],
  ])('names the refused name for %s', async (_, found) => {
    const response = await request(createTestApp({ findById: async () => found }))
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: '  ', version: nameVersion });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: 'validation_failed' });
  });

  it('answers 409 rather than the refused name for a draft locked for review', async () => {
    const updateDraft = vi.fn();
    const findById = async () => ({ ...draftRow, draftLocked: true });

    const response = await request(createTestApp({ updateDraft, findById }))
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: '  ', version: nameVersion });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'locked' });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('answers not_found when there is no indicator to rename', async () => {
    const updateDraft = vi.fn();

    const response = await request(
      createTestApp({ findAccess: async () => undefined, updateDraft }),
    )
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('reports a name another indicator already holds against the field, reading nothing back', async () => {
    const findById = vi.fn();

    const response = await request(
      createTestApp({
        updateDraft: async () => ({ ok: false, reason: 'slug_taken' }),
        findById,
      }),
    )
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'Life expectancy at birth', version: nameVersion });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: 'slug_taken',
      fieldErrors: { name: 'An indicator with this name already exists' },
    });
    expect(findById).not.toHaveBeenCalled();
  });

  it('answers 404 for an indicator with no draft to rename', async () => {
    const response = await request(
      createTestApp({
        updateDraft: async () => ({ ok: false, reason: 'no_draft' }),
        findById: async () => detailRow,
      }),
    )
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no_draft' });
  });

  it('answers 409 for a draft locked for review', async () => {
    const response = await request(
      createTestApp({ updateDraft: async () => ({ ok: false, reason: 'locked' }) }),
    )
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'locked' });
  });

  it('logs the rename under the request id, by the ids alone', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');

    const response = await request(
      createTestApp(
        { updateDraft: async () => ({ ok: true }), findById: async () => draftRow },
        logger,
      ),
    )
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'A better name', version: nameVersion });

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Indicator renamed',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        indicatorId: row.id,
        shortId: 90366,
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('A better name');
    // Every line, the request line included, says who made the request by id.
    expect(lines).toContainEqual(expect.objectContaining({ res: expect.anything() }));
    expect(lines.map((line) => line.user)).toEqual(
      lines.map(() => expect.objectContaining({ id: TEST_USER_ID })),
    );
  });

  it('logs nothing when the rename is refused', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');

    await request(
      createTestApp(
        {
          updateDraft: async () => ({ ok: false, reason: 'slug_taken' }),
          findById: async () => draftRow,
        },
        logger,
      ),
    )
      .patch(path)
      .set('Authorization', await publisherAuthorization())
      .send({ name: 'Life expectancy at birth', version: nameVersion });

    expect(await handlerLogLines(lines)).toEqual([]);
  });
});

describe('POST /api/internal/indicators/:id/draft', () => {
  const path = `/api/internal/indicators/${row.id}/draft`;

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).post(path);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects an admin, who may see the indicator but not edit it', async () => {
    const draftFromPublished = vi.fn();

    const response = await request(createTestApp({ draftFromPublished }))
      .post(path)
      .set('Authorization', await publisherAuthorization(['core-admin']));

    expect(response.status).toBe(403);
    expect(draftFromPublished).not.toHaveBeenCalled();
  });

  it('opens a draft from the published version as the signed-in publisher', async () => {
    const draftFromPublished = vi.fn().mockResolvedValue({ ok: true, versionId: NEW_ID });

    const response = await request(createTestApp({ draftFromPublished }))
      .post(path)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(204);
    expect(draftFromPublished).toHaveBeenCalledWith(row.id, testActor(response));
  });

  it.each(['draft_exists', 'not_published'] as const)(
    'answers 409 %s when the repository opens no draft',
    async (reason) => {
      const response = await request(
        createTestApp({ draftFromPublished: async () => ({ ok: false, reason }) }),
      )
        .post(path)
        .set('Authorization', await publisherAuthorization());

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: reason });
    },
  );

  it('answers 404 for an indicator that does not exist', async () => {
    const draftFromPublished = vi.fn();

    const response = await request(
      createTestApp({ findAccess: async () => undefined, draftFromPublished }),
    )
      .post(path)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(404);
    expect(draftFromPublished).not.toHaveBeenCalled();
  });

  it('logs the start of the update under the request id, and nothing when it is refused', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const draftFromPublished = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, versionId: NEW_ID })
      .mockResolvedValueOnce({ ok: false, reason: 'draft_exists' });
    const app = createTestApp({ draftFromPublished }, logger);

    const response = await request(app)
      .post(path)
      .set('Authorization', await publisherAuthorization());
    await request(app)
      .post(path)
      .set('Authorization', await publisherAuthorization());

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Indicator update started',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        indicatorId: row.id,
      }),
    ]);
  });
});

describe('GET /api/internal/indicators/:id/task-list', () => {
  const draftState = {
    id: row.id,
    shortId: 90366,
    teamId: TEAM_ID,
    draft: {
      ...unansweredDraft,
      name: 'Life expectancy at birth',
      updatedAt: new Date('2026-10-22T09:30:00.123Z'),
      isLocked: false,
    },
    draftCiMethodKind: null,
    draftValueTypeName: null,
    indicatorStatus: 'new',
    draftStatus: 'draft',
    draftSubmissionStatus: null,
    draftResponseKind: null,
    draftUpdateDecision: null,
    draftReviewers: [],
  };
  const noneFound = async () => undefined;
  const neverSentBack: RevisionRoundRow = {
    hasDraft: true,
    draftLocked: false,
    submissionNumber: null,
    submissionStatus: null,
    kind: null,
    clarificationRequest: null,
    revisionResponse: null,
    flags: [],
  };

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).get(
      `/api/internal/indicators/${row.id}/task-list`,
    );

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects an admin, who may see the indicator but not edit it', async () => {
    const response = await request(createTestApp())
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await publisherAuthorization(['core-admin']));

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it('serves the draft as a task list', async () => {
    const findDraftState = vi.fn().mockResolvedValue(draftState);

    const response = await request(
      createTestApp({
        findDraftState,
        findRevisionRound: async () => neverSentBack,
        findPublishedAnswers: noneFound,
      }),
    )
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(findDraftState).toHaveBeenCalledWith(row.id);
    expect(response.body).toEqual({
      indicator: {
        id: row.id,
        shortId: 90366,
        name: 'Life expectancy at birth',
        indicatorStatus: 'new',
        draftStatus: 'draft',
        draftSubmissionStatus: null,
        draftResponseKind: null,
        draftUpdateDecision: null,
      },
      isUpdate: false,
      canSubmit: false,
      changedTasks: [],
      review: null,
      draftUpdatedAt: '2026-10-22T09:30:00.123Z',
      editable: true,
      actions: ['submit'],
      tasks: {
        name: 'completed',
        'data-table': 'not_started',
        'definition-and-rationale': 'not_started',
        polarity: 'not_started',
        'format-and-sources': 'not_started',
        calculation: 'not_started',
        'confidence-intervals': 'not_started',
        'update-frequency': 'not_started',
        'value-type-and-units': 'not_started',
        'period-type': 'not_started',
        'other-notes-and-caveats': 'not_started',
        'publishing-date': 'not_started',
        'qa-confirmation': 'not_started',
        'variance-and-quality': 'not_started',
        justifications: 'not_started',
        'other-comments': 'not_started',
        benchmarking: 'not_started',
        'sex-gender-and-ethnicity': 'not_started',
        ages: 'not_started',
        tagging: 'not_started',
        'research-and-statistics-links': 'not_started',
        'update-summary': 'not_started',
      },
    });
  });

  it("judges the confidence intervals by the kind of the draft's method", async () => {
    const findDraftState = vi.fn().mockResolvedValue({
      ...draftState,
      draft: { ...draftState.draft, ciMethodId: '019fa38f-0748-74b5-83b2-f5dfebffaf22' },
      draftCiMethodKind: 'none',
    });

    const response = await request(
      createTestApp({
        findDraftState,
        findRevisionRound: async () => neverSentBack,
        findPublishedAnswers: noneFound,
      }),
    )
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await publisherAuthorization());

    expect(response.body.tasks['confidence-intervals']).toBe('completed');
  });

  it('reports a draft behind a published version as an update of a live indicator', async () => {
    const findDraftState = vi.fn().mockResolvedValue({ ...draftState, indicatorStatus: 'live' });
    const findPublishedAnswers = vi.fn().mockResolvedValue({
      ...draftState.draft,
      polarity: 'higher-is-better',
    });

    const response = await request(
      createTestApp({
        findDraftState,
        findRevisionRound: async () => neverSentBack,
        findPublishedAnswers,
      }),
    )
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(findPublishedAnswers).toHaveBeenCalledWith(row.id);
    expect(response.body).toMatchObject({
      indicator: { indicatorStatus: 'live', draftStatus: 'draft' },
      isUpdate: true,
      changedTasks: ['polarity'],
    });
  });

  it('serves a draft locked for review as not editable, offering its withdrawal', async () => {
    const findDraftState = vi.fn().mockResolvedValue({
      ...draftState,
      draft: { ...draftState.draft, isLocked: true },
      draftSubmissionStatus: 'submitted',
    });

    const response = await request(
      createTestApp({
        findDraftState,
        findRevisionRound: async () => neverSentBack,
        findPublishedAnswers: noneFound,
      }),
    )
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      indicator: { draftSubmissionStatus: 'submitted' },
      editable: false,
      actions: ['withdraw'],
    });
  });

  it('serves the round that sent the draft back, offering its resubmission', async () => {
    const findDraftState = vi.fn().mockResolvedValue({
      ...draftState,
      draftSubmissionStatus: 'changes_requested',
      draftResponseKind: 'pre_imrg_feedback',
      draftUpdateDecision: null,
    });
    const flags = [
      {
        task: 'polarity',
        notes: 'Is higher better?',
        reviewerName: 'Sam Reviewer',
        cleared: false,
      },
    ];
    const findRevisionRound = vi.fn().mockResolvedValue({
      ...neverSentBack,
      submissionStatus: 'changes_requested',
      kind: 'pre_imrg_feedback',
      clarificationRequest: { notes: 'Which years?', reviewerName: 'Sam Reviewer' },
      flags,
    });

    const response = await request(
      createTestApp({ findDraftState, findRevisionRound, findPublishedAnswers: noneFound }),
    )
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(findRevisionRound).toHaveBeenCalledWith(row.id);
    expect(response.body).toMatchObject({
      canSubmit: false,
      review: {
        kind: 'pre_imrg_feedback',
        clarificationRequest: { notes: 'Which years?', reviewerName: 'Sam Reviewer' },
        flags,
        revisionResponse: null,
      },
      actions: ['resubmit'],
    });
  });

  it('answers 404 for an indicator that does not exist', async () => {
    const findDraftState = vi.fn().mockResolvedValue(undefined);

    const response = await request(
      createTestApp({
        findDraftState,
        findRevisionRound: async () => neverSentBack,
        findPublishedAnswers: noneFound,
      }),
    )
      .get('/api/internal/indicators/00000000-0000-7000-8000-000000000000/task-list')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('answers 404 for an indicator with no draft to edit', async () => {
    const findDraftState = vi.fn().mockResolvedValue({
      ...draftState,
      draft: null,
      indicatorStatus: 'live',
      draftStatus: null,
    });

    const response = await request(
      createTestApp({
        findDraftState,
        findRevisionRound: async () => neverSentBack,
        findPublishedAnswers: noneFound,
      }),
    )
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no_draft' });
  });

  it('rejects an id that is not a UUID without asking the repository', async () => {
    const findDraftState = vi.fn();

    const response = await request(
      createTestApp({
        findDraftState,
        findRevisionRound: async () => neverSentBack,
        findPublishedAnswers: noneFound,
      }),
    )
      .get('/api/internal/indicators/108/task-list')
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
    expect(findDraftState).not.toHaveBeenCalled();
  });
});

describe('an IMRG reviewer assigned to an indicator', () => {
  const findAccess = async () => assignedToTestUser;

  it.each([
    ['who publishes for another team', reviewerAuthorization],
    ['who does not publish', () => testAuthorization(['imrg-reviewer'], [])],
  ])('may not rename it, %s', async (_who, cookie) => {
    const updateDraft = vi.fn();

    const response = await request(createTestApp({ findAccess, updateDraft }))
      .patch(`/api/internal/indicators/${row.id}`)
      .set('Authorization', await cookie())
      .send({ name: 'A better name', version: nameVersion });

    expect(response.status).toBe(403);
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('may see it, so is refused its task list', async () => {
    const response = await request(createTestApp({ findAccess }))
      .get(`/api/internal/indicators/${row.id}/task-list`)
      .set('Authorization', await reviewerAuthorization());

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });
});
