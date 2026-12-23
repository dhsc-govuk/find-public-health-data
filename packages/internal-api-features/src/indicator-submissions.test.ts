import { request } from '@fphd/express/testing';
import type { Logger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import { FLAGGABLE_TASK_KEYS } from '@fphd/utils/indicator-task-key';
import type { Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import type { IndicatorAdminDetailRow } from './indicator-list-repository.ts';
import { indicatorSubmissionsRouter } from './indicator-submissions.ts';
import {
  createFakeInternalRepositories,
  createRouterTestApp,
  type FakeInternalRepositoryOverrides,
  handlerLogLines,
  TEST_TEAM_ID,
  TEST_USER_ID,
  testActor,
  testAuthenticator,
  testAuthorization,
} from './testing.ts';

const ID = '00000000-0000-7000-8000-000000000001';
const OTHER_TEAM_ID = '00000000-0000-7000-8000-00000000000b';
const REVIEWER_OID = '00000000-0000-7000-8000-0000000000b1';
const ROLE_HOLDER_ID = '00000000-0000-7000-8000-0000000000a1';
const DRAFT_UPDATED_AT = '2026-10-22T09:30:00.123Z';
// Midday on 2 November 2026 in the UK, which is on GMT then.
const NOW = new Date('2026-11-02T12:00:00.000Z');

const submittedRow: IndicatorAdminDetailRow = {
  id: ID,
  name: 'Life expectancy at birth',
  teamId: TEST_TEAM_ID,
  updatedAt: new Date('2026-10-22T09:30:00.123Z'),
  indicatorStatus: 'new',
  draftStatus: 'draft',
  draftLocked: true,
  draftSubmissionStatus: 'submitted',
  draftResponseKind: null,
  draftUpdateDecision: null,
  draftReviewers: [],
  shortId: 90366,
  publishedSlug: null,
  draftSubmissionNumber: 1,
  draftScheduledPublishAt: null,
  draftFastTrackReason: null,
  draftFirstSubmittedAt: null,
  draftResponse: null,
  draftUpdatedAt: new Date('2026-10-20T09:00:00.000Z'),
  draftSubmissionsWithdrawn: false,
};

/** The indicator's lookups, for an indicator in `teamId`. */
function inTeam(teamId: string): FakeInternalRepositoryOverrides['indicators'] {
  return { findById: async () => ({ ...submittedRow, teamId }) };
}

const noIndicator: FakeInternalRepositoryOverrides['indicators'] = {
  findById: async () => undefined,
};

function createTestApp(
  overrides: FakeInternalRepositoryOverrides['indicators'] = {},
  logger?: Logger,
): Express {
  const indicators = { ...inTeam(TEST_TEAM_ID), ...overrides };
  const { findById } = indicators;
  // The guard reads its access row from the same indicator `findById` serves.
  const repositories = createFakeInternalRepositories({
    indicators: { ...(findById && { findAccess: findById }), ...indicators },
  });

  return createRouterTestApp(
    indicatorSubmissionsRouter(
      repositories.indicators,
      testAuthenticator,
      async (oids) => (oids.includes(REVIEWER_OID) ? [ROLE_HOLDER_ID] : []),
      () => NOW,
    ),
    logger,
  );
}

function publisherAuthorization(roles: readonly string[] = ['data-publisher']) {
  return testAuthorization(roles);
}

describe.each([
  ['submit', { draftUpdatedAt: DRAFT_UPDATED_AT }],
  ['withdraw', { submissionNumber: 1 }],
] as const)('POST /api/internal/indicators/:id/%s', (step, body) => {
  const path = `/api/internal/indicators/${ID}/${step}`;
  const method = step === 'submit' ? 'submit' : 'withdraw';

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).post(path).send(body);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects a signed-in non-publisher', async () => {
    const response = await request(createTestApp())
      .post(path)
      .set('Authorization', await publisherAuthorization(['core-admin']))
      .send(body);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it("answers a publisher another team's indicator as not found", async () => {
    const takeStep = vi.fn();

    const response = await request(createTestApp({ ...inTeam(OTHER_TEAM_ID), [method]: takeStep }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
    expect(takeStep).not.toHaveBeenCalled();
  });

  it.each([
    ['who publishes for another team', ['data-publisher', 'imrg-reviewer']],
    ['who does not publish', ['imrg-reviewer']],
  ])('refuses an IMRG reviewer assigned to the indicator, %s', async (_who, roles) => {
    const takeStep = vi.fn();

    const assigned = {
      findById: async () => ({
        ...submittedRow,
        teamId: OTHER_TEAM_ID,
        draftReviewers: [{ id: TEST_USER_ID, name: 'A reviewer' }],
      }),
    };

    const response = await request(createTestApp({ ...assigned, [method]: takeStep }))
      .post(path)
      .set('Authorization', await testAuthorization(roles))
      .send(body);

    expect(response.status).toBe(403);
    expect(takeStep).not.toHaveBeenCalled();
  });

  it('rejects an id that is not a UUID without asking the repository', async () => {
    const response = await request(createTestApp())
      .post(`/api/internal/indicators/108/${step}`)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it('answers 404 for an indicator that does not exist', async () => {
    const response = await request(createTestApp(noIndicator))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('reads the indicator once, for its access', async () => {
    const findAccess = vi.fn().mockResolvedValue(submittedRow);
    const findById = vi.fn();
    const takeStep = vi.fn().mockResolvedValue({ ok: true });

    const response = await request(createTestApp({ findAccess, findById, [method]: takeStep }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(204);
    expect(findAccess).toHaveBeenCalledOnce();
    expect(findById).not.toHaveBeenCalled();
  });

  it('answers 404 for an indicator with no draft', async () => {
    const takeStep = vi.fn().mockResolvedValue({ ok: false, reason: 'no_draft' });

    const response = await request(createTestApp({ [method]: takeStep }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no_draft' });
  });

  it('answers 409 when the workflow does not allow the step now', async () => {
    const takeStep = vi.fn().mockResolvedValue({ ok: false, reason: 'not_allowed' });

    const response = await request(createTestApp({ [method]: takeStep }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'not_allowed' });
  });

  it('takes the step as the signed-in publisher, answering 204, and logs it', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const takeStep = vi.fn().mockResolvedValue({ ok: true });

    const response = await request(createTestApp({ [method]: takeStep }, logger))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(takeStep.mock.calls[0]?.at(0)).toBe(ID);
    expect(takeStep.mock.calls[0]?.at(-1)).toEqual(testActor(response));
    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: step === 'submit' ? 'Indicator submitted' : 'Indicator submission withdrawn',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        indicatorId: ID,
      }),
    ]);
    // Every line, the request line included, says who made the request by id.
    expect(lines).toContainEqual(expect.objectContaining({ res: expect.anything() }));
    expect(lines.map((line) => line.user)).toEqual(
      lines.map(() => expect.objectContaining({ id: TEST_USER_ID })),
    );
  });

  it('answers a repeat of a step already taken for it with 204, logging nothing', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const takeStep = vi.fn().mockResolvedValue({ ok: true, repeated: true });

    const response = await request(createTestApp({ [method]: takeStep }, logger))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(204);
    expect(await handlerLogLines(lines)).toEqual([]);
  });
});

describe('POST /api/internal/indicators/:id/submit', () => {
  const path = `/api/internal/indicators/${ID}/submit`;

  it('submits the draft as it was shown, by its last edit', async () => {
    const submit = vi.fn().mockResolvedValue({ ok: true });

    const response = await request(createTestApp({ submit }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send({ draftUpdatedAt: DRAFT_UPDATED_AT });

    expect(response.status).toBe(204);
    expect(submit).toHaveBeenCalledWith(ID, new Date(DRAFT_UPDATED_AT), [], testActor(response));
  });

  it('passes on who may review, for a resubmission to keep its reviewers', async () => {
    const submit = vi.fn().mockResolvedValue({ ok: true });

    const response = await request(createTestApp({ submit }))
      .post(path)
      .set(
        'Authorization',
        await testAuthorization(['data-publisher'], undefined, { directory: true }),
      )
      .send({ draftUpdatedAt: DRAFT_UPDATED_AT, reviewerOids: [REVIEWER_OID] });

    expect(response.status).toBe(204);
    expect(submit).toHaveBeenCalledWith(
      ID,
      new Date(DRAFT_UPDATED_AT),
      [ROLE_HOLDER_ID],
      testActor(response),
    );
  });

  it('refuses who may review from a client that may not report what Entra says', async () => {
    const submit = vi.fn();

    const response = await request(createTestApp({ submit }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send({ draftUpdatedAt: DRAFT_UPDATED_AT, reviewerOids: [REVIEWER_OID] });

    expect(response.status).toBe(403);
    expect(submit).not.toHaveBeenCalled();
  });

  it('refuses a list of reviewers that is not one', async () => {
    const response = await request(createTestApp())
      .post(path)
      .set(
        'Authorization',
        await testAuthorization(['data-publisher'], undefined, { directory: true }),
      )
      .send({ draftUpdatedAt: DRAFT_UPDATED_AT, reviewerOids: ['jamie'] });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_request' });
  });

  it.each([
    ['a missing last edit', {}],
    ['a last edit with no time', { draftUpdatedAt: '2026-10-22' }],
  ])('refuses %s without asking the repository', async (_, body) => {
    const submit = vi.fn();

    const response = await request(createTestApp({ submit }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_draft_updated_at' });
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(['changed', 'incomplete', 'flagged', 'no_response'])(
    'answers 409 %s when the draft refuses',
    async (reason) => {
      const submit = vi.fn().mockResolvedValue({ ok: false, reason });

      const response = await request(createTestApp({ submit }))
        .post(path)
        .set('Authorization', await publisherAuthorization())
        .send({ draftUpdatedAt: DRAFT_UPDATED_AT });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: reason });
    },
  );
});

describe('POST /api/internal/indicators/:id/withdraw', () => {
  const path = `/api/internal/indicators/${ID}/withdraw`;

  it('withdraws the submission the publisher was shown, by its number', async () => {
    const withdraw = vi.fn().mockResolvedValue({ ok: true });

    const response = await request(createTestApp({ withdraw }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send({ submissionNumber: 2 });

    expect(response.status).toBe(204);
    expect(withdraw).toHaveBeenCalledWith(ID, 2, testActor(response));
  });

  it.each([
    ['a missing number', {}],
    ['a number as text', { submissionNumber: '2' }],
    ['a number below 1', { submissionNumber: 0 }],
  ])('refuses %s without asking the repository', async (_, body) => {
    const withdraw = vi.fn();

    const response = await request(createTestApp({ withdraw }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_submission_number' });
    expect(withdraw).not.toHaveBeenCalled();
  });

  it('answers 409 changed when a newer submission has replaced the one shown', async () => {
    const withdraw = vi.fn().mockResolvedValue({ ok: false, reason: 'changed' });

    const response = await request(createTestApp({ withdraw }))
      .post(path)
      .set('Authorization', await publisherAuthorization())
      .send({ submissionNumber: 1 });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'changed' });
  });
});

describe('POST /api/internal/indicators/:id/assign-reviewers', () => {
  const path = `/api/internal/indicators/${ID}/assign-reviewers`;
  const REVIEWER = '00000000-0000-7000-8000-0000000000a1';
  const OTHER_REVIEWER = '00000000-0000-7000-8000-0000000000a2';
  const body = {
    submissionNumber: 1,
    previousReviewerIds: [],
    reviewerIds: [REVIEWER],
    reviewerOids: [REVIEWER_OID],
  };

  function managerAuthorization() {
    return testAuthorization(['imrg-manager'], [], { directory: true });
  }

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).post(path).send(body);

    expect(response.status).toBe(401);
  });

  it('refuses a client that may not report what Entra says', async () => {
    const assignReviewers = vi.fn();

    const response = await request(createTestApp({ assignReviewers }))
      .post(path)
      .set('Authorization', await testAuthorization(['imrg-manager'], []))
      .send(body);

    expect(response.status).toBe(403);
    expect(assignReviewers).not.toHaveBeenCalled();
  });

  it('answers a reviewer, who may not see it, as not found', async () => {
    const assignReviewers = vi.fn();

    const response = await request(createTestApp({ assignReviewers }))
      .post(path)
      .set('Authorization', await testAuthorization(['imrg-reviewer']))
      .send(body);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
    expect(assignReviewers).not.toHaveBeenCalled();
  });

  it.each([
    ['a publisher in its team', ['data-publisher']],
    ['an admin', ['core-admin']],
  ])('refuses %s', async (_, roles) => {
    const assignReviewers = vi.fn();

    const response = await request(createTestApp({ assignReviewers }))
      .post(path)
      .set('Authorization', await testAuthorization(roles))
      .send(body);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
    expect(assignReviewers).not.toHaveBeenCalled();
  });

  it('rejects an id that is not a UUID', async () => {
    const response = await request(createTestApp())
      .post('/api/internal/indicators/108/assign-reviewers')
      .set('Authorization', await managerAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it('answers 404 for an indicator that does not exist', async () => {
    const response = await request(createTestApp(noIndicator))
      .post(path)
      .set('Authorization', await managerAuthorization())
      .send(body);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('assigns the reviewers as the signed-in manager, answering 204, and logs it', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const assignReviewers = vi.fn().mockResolvedValue({ ok: true });
    const change = {
      submissionNumber: 2,
      previousReviewerIds: [REVIEWER],
      reviewerIds: [OTHER_REVIEWER, REVIEWER],
    };

    const response = await request(createTestApp({ assignReviewers }, logger))
      .post(path)
      .set('Authorization', await managerAuthorization())
      .send({ ...change, reviewerOids: [REVIEWER_OID] });

    expect(response.status).toBe(204);
    expect(assignReviewers).toHaveBeenCalledWith(ID, change, [ROLE_HOLDER_ID], testActor(response));
    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({ level: 30, msg: 'Reviewers assigned', indicatorId: ID }),
    ]);
  });

  it.each([
    ['no reviewers', { ...body, reviewerIds: [] }, 'no_reviewers'],
    ['a reviewer twice', { ...body, reviewerIds: [REVIEWER, REVIEWER] }, 'duplicate_reviewers'],
    ['a reviewer id that is not one', { ...body, reviewerIds: ['jamie'] }, 'invalid_request'],
    ['no submission number', { ...body, submissionNumber: undefined }, 'invalid_request'],
    ['no list of who may review', { ...body, reviewerOids: undefined }, 'invalid_request'],
    ['no reviewers shown', { ...body, previousReviewerIds: undefined }, 'invalid_request'],
  ])('refuses %s without asking the repository', async (_, sent, error) => {
    const assignReviewers = vi.fn();

    const response = await request(createTestApp({ assignReviewers }))
      .post(path)
      .set('Authorization', await managerAuthorization())
      .send(sent);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error });
    expect(assignReviewers).not.toHaveBeenCalled();
  });

  it('answers 404 for an indicator with no draft', async () => {
    const assignReviewers = vi.fn().mockResolvedValue({ ok: false, reason: 'no_draft' });

    const response = await request(createTestApp({ assignReviewers }))
      .post(path)
      .set('Authorization', await managerAuthorization())
      .send(body);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no_draft' });
  });

  it.each(['not_allowed', 'changed', 'not_a_reviewer'])(
    'answers 409 %s when the repository refuses',
    async (reason) => {
      const assignReviewers = vi.fn().mockResolvedValue({ ok: false, reason });

      const response = await request(createTestApp({ assignReviewers }))
        .post(path)
        .set('Authorization', await managerAuthorization())
        .send(body);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: reason });
    },
  );
});

describe('POST /api/internal/indicators/:id/review-response', () => {
  const path = `/api/internal/indicators/${ID}/review-response`;
  const OTHER_REVIEWER = '00000000-0000-7000-8000-0000000000a2';
  const minorRevisions = {
    submissionNumber: 1,
    kind: 'minor_revisions',
    imrgReviewedOn: '2026-10-29',
    clarificationRequest: null,
    flags: [{ task: 'polarity', notes: ' Higher is better here ' }],
  };

  /** Another team's indicator in review, with the test user among its reviewers when told. */
  function inReview(reviewerIds: string[] = [TEST_USER_ID]) {
    return {
      findById: async (): Promise<IndicatorAdminDetailRow> => ({
        ...submittedRow,
        teamId: OTHER_TEAM_ID,
        draftSubmissionStatus: 'in_review',
        draftReviewers: reviewerIds.map((id) => ({ id, name: 'A reviewer' })),
        draftFirstSubmittedAt: new Date('2026-10-20T23:30:00.000Z'),
      }),
    };
  }

  function reviewerAuthorization() {
    return testAuthorization(['imrg-reviewer'], []);
  }

  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp(inReview())).post(path).send(minorRevisions);

    expect(response.status).toBe(401);
  });

  it("answers a publisher another team's indicator as not found", async () => {
    const respond = vi.fn();

    const response = await request(createTestApp({ ...inReview(), respond }))
      .post(path)
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send(minorRevisions);

    expect(response.status).toBe(404);
    expect(respond).not.toHaveBeenCalled();
  });

  it.each([
    ['the IMRG manager', ['imrg-manager']],
    ['an admin', ['core-admin']],
  ])('refuses %s', async (_, roles) => {
    const respond = vi.fn();

    const response = await request(createTestApp({ ...inReview(), respond }))
      .post(path)
      .set('Authorization', await testAuthorization(roles))
      .send(minorRevisions);

    expect(response.status).toBe(403);
    expect(respond).not.toHaveBeenCalled();
  });

  it('rejects an id that is not a UUID', async () => {
    const response = await request(createTestApp(inReview()))
      .post('/api/internal/indicators/108/review-response')
      .set('Authorization', await reviewerAuthorization())
      .send(minorRevisions);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it.each([
    ['an indicator that does not exist', noIndicator],
    ['an indicator the reviewer is not assigned to', inReview([OTHER_REVIEWER])],
  ])('answers 404 for %s', async (_, overrides) => {
    const response = await request(createTestApp(overrides))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send(minorRevisions);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('answers 403 to a reviewer who may see the indicator but is not assigned to it', async () => {
    const respond = vi.fn();
    const inOwnTeam = {
      findById: async () => ({ ...submittedRow, draftSubmissionStatus: 'in_review' as const }),
    };

    const response = await request(createTestApp({ ...inOwnTeam, respond }))
      .post(path)
      .set('Authorization', await testAuthorization(['data-publisher', 'imrg-reviewer']))
      .send(minorRevisions);

    expect(response.status).toBe(403);
    expect(respond).not.toHaveBeenCalled();
  });

  it('records the response as the signed-in reviewer, answering 204, and logs it', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const respond = vi.fn().mockResolvedValue({ ok: true });

    const response = await request(createTestApp({ ...inReview(), respond }, logger))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send(minorRevisions);

    expect(response.status).toBe(204);
    expect(respond).toHaveBeenCalledWith(
      ID,
      { ...minorRevisions, flags: [{ task: 'polarity', notes: 'Higher is better here' }] },
      testActor(response),
    );
    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        msg: 'Review response recorded',
        indicatorId: ID,
        kind: 'minor_revisions',
      }),
    ]);
  });

  it('records a valid response without reading the indicator beyond its access check', async () => {
    const { findById: findAccess } = inReview();
    const findById = vi.fn(findAccess);
    const respond = vi.fn().mockResolvedValue({ ok: true });

    const response = await request(createTestApp({ findAccess, findById, respond }))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send(minorRevisions);

    expect(response.status).toBe(204);
    expect(findById).not.toHaveBeenCalled();
  });

  it('accepts a response over the default body limit but within the text limits', async () => {
    const respond = vi.fn().mockResolvedValue({ ok: true });
    const flags = FLAGGABLE_TASK_KEYS.map((task) => ({ task, notes: 'é'.repeat(10_000) }));
    const sent = { ...minorRevisions, clarificationRequest: 'é'.repeat(10_000), flags };

    expect(Buffer.byteLength(JSON.stringify(sent))).toBeGreaterThan(100_000);

    const response = await request(createTestApp({ ...inReview(), respond }))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send(sent);

    expect(response.status).toBe(204);
    expect(respond).toHaveBeenCalledWith(ID, sent, testActor(response));
  });

  it.each([
    ['no body', undefined],
    ['an unknown kind', { ...minorRevisions, kind: 'rejected' }],
    [
      'a task that cannot be flagged',
      { ...minorRevisions, flags: [{ task: 'justifications', notes: 'x' }] },
    ],
    ['an approval with flags', { ...minorRevisions, kind: 'approved' }],
    [
      'an approval with a clarification request',
      { ...minorRevisions, kind: 'approved', flags: [], clarificationRequest: 'Why?' },
    ],
  ])('refuses %s as invalid without asking the repository', async (_, sent) => {
    const respond = vi.fn();

    const response = await request(createTestApp({ ...inReview(), respond }))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send(sent);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_request' });
    expect(respond).not.toHaveBeenCalled();
  });

  it('names the fields at fault, such as feedback with neither a flag nor a request', async () => {
    const respond = vi.fn();

    const response = await request(createTestApp({ ...inReview(), respond }))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send({ ...minorRevisions, imrgReviewedOn: '2026-11-03', flags: [] });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: {
        imrgReviewedOn: 'Date reviewed by IMRG must be today or in the past',
        flags: 'Select what needs to be revised or clarified',
      },
    });
    expect(respond).not.toHaveBeenCalled();
  });

  it.each([
    ['a new indicator', 'new', 'Enter the revisions advised for polarity'],
    ['an update', 'live', 'Enter the revisions needed for polarity'],
  ] as const)('words an empty flag for %s', async (_, indicatorStatus, message) => {
    const respond = vi.fn();
    const inReviewRow = await inReview().findById();

    const response = await request(
      createTestApp({ findById: async () => ({ ...inReviewRow, indicatorStatus }), respond }),
    )
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send({
        ...minorRevisions,
        kind: 'pre_imrg_feedback',
        imrgReviewedOn: null,
        flags: [{ task: 'polarity', notes: '' }],
      });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { 'flags.polarity': message },
    });
    expect(respond).not.toHaveBeenCalled();
  });

  it('names the date when it is before the first submission', async () => {
    const respond = vi.fn().mockResolvedValue({ ok: false, reason: 'reviewed_before_submission' });

    const response = await request(createTestApp({ ...inReview(), respond }))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send(minorRevisions);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { imrgReviewedOn: 'Date reviewed by IMRG must be on or after 21 October 2026' },
    });
  });

  it('answers 404 for an indicator with no draft', async () => {
    const respond = vi.fn().mockResolvedValue({ ok: false, reason: 'no_draft' });

    const response = await request(createTestApp({ ...inReview(), respond }))
      .post(path)
      .set('Authorization', await reviewerAuthorization())
      .send(minorRevisions);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no_draft' });
  });

  it.each(['not_allowed', 'changed', 'not_a_reviewer', 'no_publication_date'])(
    'answers 409 %s when the repository refuses',
    async (reason) => {
      const respond = vi.fn().mockResolvedValue({ ok: false, reason });

      const response = await request(createTestApp({ ...inReview(), respond }))
        .post(path)
        .set('Authorization', await reviewerAuthorization())
        .send(minorRevisions);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: reason });
    },
  );
});
