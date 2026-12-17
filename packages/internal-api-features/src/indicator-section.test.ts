import { request } from '@fphd/express/testing';
import type { Logger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import type { Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import {
  ANSWER_NOT_READ,
  definitionAndRationaleSection,
  justificationsSection,
  otherCommentsSection,
} from './contract.ts';
import { editVersion } from './edit-version.ts';
import { researchLinksSection } from './indicator-research-links-contract.ts';
import { indicatorSectionRouter, yesNoDetailColumns } from './indicator-section.ts';
import {
  definitionAndRationaleColumns,
  justificationsColumns,
} from './indicator-section-columns.ts';
import { researchLinksColumns } from './indicator-section-list-columns.ts';
import { researchLinksDraftContext } from './indicator-section-validators.ts';
import {
  createFakeInternalRepositories,
  createRouterTestApp,
  type FakeInternalRepositoryOverrides,
  handlerLogLines,
  inTestTeam,
  TEST_USER_ID,
  testActor,
  testAuthenticator,
  testAuthorization,
} from './testing.ts';
import { LONG_TEXT_MAX_LENGTH } from './text-contract.ts';

// What every section's endpoints share, shown through the first section built on them.

const id = '00000000-0000-7000-8000-000000000001';
const path = `/api/internal/indicators/${id}/definition-and-rationale`;

const draftState = {
  id,
  shortId: 90366,
  draft: { definition: 'Stored definition', rationale: 'Stored rationale' },
  indicatorStatus: 'new',
  draftStatus: 'draft',
};

const lockedState = { ...draftState, draft: { ...draftState.draft, isLocked: true } };

const noDraftState = { ...draftState, draft: null, indicatorStatus: 'live', draftStatus: null };

const answers = { definition: 'A definition', rationale: 'A rationale' };

const storedAnswers = { definition: 'Stored definition', rationale: 'Stored rationale' };

const storedVersion = editVersion(storedAnswers);

const save = { answers, version: storedVersion };

const otherVersion = editVersion({ definition: 'Saved since', rationale: 'Stored rationale' });

function createTestApp(
  overrides: FakeInternalRepositoryOverrides['indicators'] = {},
  logger?: Logger,
): Express {
  const repositories = createFakeInternalRepositories({
    indicators: { ...inTestTeam, ...overrides },
  });

  return createRouterTestApp(
    indicatorSectionRouter(
      repositories.indicators,
      testAuthenticator,
      definitionAndRationaleSection,
      definitionAndRationaleColumns,
    ),
    logger,
  );
}

function publisherAuthorization(roles: readonly string[] = ['data-publisher']) {
  return testAuthorization(roles);
}

describe.each(['get', 'put'] as const)('%s on a section', (method) => {
  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp())[method](path).send(save);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('rejects an admin, who may see the indicator but not edit it', async () => {
    const response = await request(createTestApp())
      [method](path)
      .set('Authorization', await publisherAuthorization(['core-admin']))
      .send(save);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it('rejects an id that is not a UUID without asking the repository', async () => {
    const findDraftState = vi.fn();
    const updateDraft = vi.fn();

    const response = await request(createTestApp({ findDraftState, updateDraft }))
      [method]('/api/internal/indicators/108/definition-and-rationale')
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
    expect(findDraftState).not.toHaveBeenCalled();
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('answers not_found for an indicator that does not exist', async () => {
    const updateDraft = vi.fn();

    const response = await request(
      createTestApp({ findAccess: async () => undefined, updateDraft }),
    )
      [method](path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('answers no_draft for an indicator with no draft to edit', async () => {
    const response = await request(
      createTestApp({
        findDraftState: vi.fn().mockResolvedValue(noDraftState),
        updateDraft: async () => ({ ok: false, reason: 'no_draft' }),
      }),
    )
      [method](path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no_draft' });
  });

  it('answers locked for a draft locked for review', async () => {
    const response = await request(
      createTestApp({
        findDraftState: vi.fn().mockResolvedValue(lockedState),
        updateDraft: async () => ({ ok: false, reason: 'locked' }),
      }),
    )
      [method](path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'locked' });
  });
});

describe('GET on a section', () => {
  it("serves the draft's answers", async () => {
    const findDraftState = vi.fn().mockResolvedValue(draftState);

    const response = await request(createTestApp({ findDraftState }))
      .get(path)
      .set('Authorization', await publisherAuthorization());

    expect(response.status).toBe(200);
    expect(findDraftState).toHaveBeenCalledWith(id);
    expect(response.body).toEqual({ answers: storedAnswers, version: storedVersion });
  });
});

describe('PUT on a section', () => {
  it('writes the answers as the signed-in publisher and serves them back as stored', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const findDraftState = vi.fn().mockResolvedValue(draftState);

    const response = await request(createTestApp({ updateDraft, findDraftState }))
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalledWith(
      id,
      'definition-and-rationale',
      answers,
      {},
      testActor(response),
      {
        version: storedVersion,
        versionOf: expect.any(Function),
      },
    );
    expect(response.body).toEqual({ answers: storedAnswers, version: storedVersion });
  });

  it("takes the draft's version from this section's answers alone", async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });

    await request(
      createTestApp({ updateDraft, findDraftState: vi.fn().mockResolvedValue(draftState) }),
    )
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    const versionOf = updateDraft.mock.lastCall?.[5].versionOf;
    expect(versionOf(draftState.draft)).toBe(storedVersion);
    expect(versionOf({ ...draftState.draft, polarity: 'Something else' })).toBe(storedVersion);
    expect(versionOf({ ...draftState.draft, definition: 'Saved since' })).toBe(otherVersion);
  });

  it('answers changed, with the version now, for a section changed since the form showed it', async () => {
    const findDraftState = vi.fn();

    const response = await request(
      createTestApp({
        updateDraft: async () => ({ ok: false, reason: 'changed', version: otherVersion }),
        findDraftState,
      }),
    )
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'changed', version: otherVersion });
    expect(findDraftState).not.toHaveBeenCalled();
  });

  it.each([
    ['no version', { answers }],
    ['a version the API did not make', { answers, version: 'stale' }],
    ['answers alone, outside the save', answers],
  ])('refuses a save with %s without writing', async (_, body) => {
    const updateDraft = vi.fn();

    const response = await request(createTestApp({ updateDraft }))
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_version' });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('writes nothing when any answer is refused, naming each field refused', async () => {
    const updateDraft = vi.fn();
    const findById = vi.fn().mockResolvedValue({ draftLocked: false });

    const response = await request(createTestApp({ updateDraft, findById }))
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send({ answers: { definition: '', rationale: 108 }, version: storedVersion });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: {
        definition: 'Enter the definition of the indicator',
        rationale: ANSWER_NOT_READ,
      },
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('gives a written message to an answer missing from the body', async () => {
    const updateDraft = vi.fn();
    const findById = vi.fn().mockResolvedValue({ draftLocked: false });

    const response = await request(createTestApp({ updateDraft, findById }))
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send({ answers: { definition: 'A definition' }, version: storedVersion });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { rationale: ANSWER_NOT_READ },
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it.each([
    ['no indicator', undefined],
    ['no draft', { draftStatus: null, draftLocked: false }],
  ])('names the refused answers for %s', async (_, found) => {
    const findById = vi.fn().mockResolvedValue(found);

    const response = await request(createTestApp({ findById }))
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send({ answers: { definition: '' }, version: storedVersion });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: 'validation_failed' });
  });

  it('answers locked rather than the refused answers for a draft locked for review', async () => {
    const updateDraft = vi.fn();
    const findById = vi.fn().mockResolvedValue({ draftLocked: true });

    const response = await request(createTestApp({ updateDraft, findById }))
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send({ answers: { definition: '' }, version: storedVersion });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'locked' });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('logs the save under the request id, by the ids and the section alone', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');

    const response = await request(
      createTestApp(
        {
          updateDraft: async () => ({ ok: true }),
          findDraftState: vi.fn().mockResolvedValue(draftState),
        },
        logger,
      ),
    )
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Indicator section saved',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        indicatorId: id,
        shortId: 90366,
        section: 'definition-and-rationale',
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('A definition');
    // Every line, the request line included, says who made the request by id.
    expect(lines).toContainEqual(expect.objectContaining({ res: expect.anything() }));
    expect(lines.map((line) => line.user)).toEqual(
      lines.map(() => expect.objectContaining({ id: TEST_USER_ID })),
    );
  });

  it('logs nothing when the save is refused', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');

    await request(
      createTestApp(
        {
          updateDraft: async () => ({ ok: false, reason: 'no_draft' }),
          findDraftState: vi.fn().mockResolvedValue(noDraftState),
        },
        logger,
      ),
    )
      .put(path)
      .set('Authorization', await publisherAuthorization())
      .send(save);

    expect(await handlerLogLines(lines)).toEqual([]);
  });
});

describe('PUT on the justifications section', () => {
  // Six textareas of 10,000 emoji, each 4 bytes in UTF-8: the largest save any section takes.
  // The contract accepts text in every textarea whatever the yes or no answers are.
  const longest = '\u{1F600}'.repeat(LONG_TEXT_MAX_LENGTH);
  const largestAnswers = {
    ciMethodJustification: longest,
    dataSourcesJustification: longest,
    inequalitiesIncluded: longest,
    hasExclusions: 'yes',
    exclusionsDetail: longest,
    hasAutomation: 'yes',
    automationDetail: longest,
    noAutomationReason: longest,
  };

  it('saves the largest answers the contract allows', async () => {
    const repositories = createFakeInternalRepositories({
      indicators: {
        ...inTestTeam,
        updateDraft: vi.fn().mockResolvedValue({ ok: true }),
        findDraftState: vi.fn().mockResolvedValue(draftState),
      },
    });
    const app = createRouterTestApp(
      indicatorSectionRouter(
        repositories.indicators,
        testAuthenticator,
        justificationsSection,
        justificationsColumns,
      ),
    );
    const sent = { answers: largestAnswers, version: storedVersion };

    expect(Buffer.byteLength(JSON.stringify(sent))).toBeGreaterThan(240_000);

    const response = await request(app)
      .put(`/api/internal/indicators/${id}/justifications`)
      .set('Authorization', await publisherAuthorization())
      .send(sent);

    expect(response.status).toBe(200);
    expect(repositories.indicators.updateDraft).toHaveBeenCalledWith(
      id,
      'justifications',
      expect.objectContaining({ ciMethodJustification: longest, automationDetail: longest }),
      {},
      testActor(response),
      expect.anything(),
    );
  });
});

describe('PUT on the research and statistics links section', () => {
  const july = {
    url: 'https://www.gov.uk/government/statistics/profile-update-july-2026',
    linkText: 'Profile update: July 2026',
    addedInVersionId: '019fa38f-073f-764e-9ac6-1c4d03b10010',
    publishedAt: new Date('2026-07-10T09:30:00.000Z'),
  };
  const october = {
    url: 'https://www.gov.uk/government/statistics/profile-update-october-2026',
    linkText: 'Profile update: October 2026',
    addedInVersionId: '019fa38f-073f-764e-9ac6-1c4d03b10011',
    publishedAt: new Date('2026-10-09T09:30:00.000Z'),
  };
  const updatePath = `/api/internal/indicators/${id}/research-and-statistics-links`;

  function updateWithLinks(researchLinks: (typeof july)[]) {
    return {
      ...draftState,
      indicatorStatus: 'live',
      draft: { ...draftState.draft, hasResearchLink: null, researchLinks },
    };
  }

  function createLinksApp(researchLinks: (typeof july)[], updateDraft = vi.fn()) {
    const repositories = createFakeInternalRepositories({
      indicators: {
        ...inTestTeam,
        findDraftState: vi.fn().mockResolvedValue(updateWithLinks(researchLinks)),
        findById: vi.fn().mockResolvedValue({ draftLocked: false }),
        updateDraft,
      },
    });
    return createRouterTestApp(
      indicatorSectionRouter(
        repositories.indicators,
        testAuthenticator,
        researchLinksSection,
        researchLinksColumns,
        researchLinksDraftContext,
      ),
    );
  }

  function versionWith(researchLinks: (typeof july)[]) {
    return editVersion(
      researchLinksColumns.fromDraft(updateWithLinks(researchLinks).draft as never),
    );
  }

  function keeping(links: (typeof july)[]) {
    return {
      hasResearchLink: '',
      researchLinkUrl: '',
      researchLinkText: '',
      earlierResearchLinks: links.map((link) => ({
        ...link,
        publishedAt: link.publishedAt.toISOString(),
      })),
    };
  }

  it('answers changed for a form that keeps an earlier link removed since it was shown', async () => {
    const updateDraft = vi.fn();

    const response = await request(createLinksApp([july], updateDraft))
      .put(updatePath)
      .set('Authorization', await publisherAuthorization())
      .send({ answers: keeping([october, july]), version: versionWith([october, july]) });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'changed', version: versionWith([july]) });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('refuses an earlier link the draft never held, sent with the version now', async () => {
    const updateDraft = vi.fn();
    const forged = { ...july, url: 'https://example.com/elsewhere' };

    const response = await request(createLinksApp([july], updateDraft))
      .put(updatePath)
      .set('Authorization', await publisherAuthorization())
      .send({ answers: keeping([forged]), version: versionWith([july]) });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { earlierResearchLinks: ANSWER_NOT_READ },
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });
});

// Checked by the typecheck: each @ts-expect-error fails it if the call compiles.
describe('yesNoDetailColumns', () => {
  it('needs a question for every yes/no column', () => {
    yesNoDetailColumns(
      justificationsSection,
      // @ts-expect-error hasAutomation is no question's answer
      [{ answer: 'hasExclusions', detail: 'exclusionsDetail', detailRequired: 'x' }],
    );
    // @ts-expect-error hasReviewerComments is no question's answer
    yesNoDetailColumns(otherCommentsSection, []);
  });

  it('takes a yes/no column alone as an answer and a text column alone as details', () => {
    yesNoDetailColumns(justificationsSection, [
      // @ts-expect-error ciMethodJustification is a text column
      { answer: 'ciMethodJustification', detail: 'dataSourcesJustification', detailRequired: 'x' },
      { answer: 'hasExclusions', detail: 'exclusionsDetail', detailRequired: 'x' },
      { answer: 'hasAutomation', detail: 'automationDetail', detailRequired: 'x' },
    ]);
    yesNoDetailColumns(otherCommentsSection, [
      // @ts-expect-error hasReviewerComments is a yes/no column
      { answer: 'hasReviewerComments', detail: 'hasReviewerComments', detailRequired: 'x' },
    ]);
  });
});
