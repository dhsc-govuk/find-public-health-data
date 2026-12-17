import { request } from '@fphd/express/testing';
import { VALUE_TYPE_IDS } from '@fphd/utils/value-type-and-unit';
import { describe, expect, it, vi } from 'vitest';
import {
  agesSection,
  benchmarkingSection,
  calculationSection,
  confidenceIntervalsSection,
  definitionAndRationaleSection,
  formatAndSourcesSection,
  indicatorTaskKeySchema,
  justificationsSection,
  otherCommentsSection,
  otherNotesAndCaveatsSection,
  periodTypeSection,
  polaritySection,
  publishingDateSection,
  qaConfirmationResponseSchema,
  qaConfirmationSection,
  researchLinksSection,
  sexGenderAndEthnicitySection,
  taggingSection,
  updateFrequencySection,
  updateSummarySection,
  valueTypeAndUnitsSection,
  varianceAndQualitySection,
} from '../contract.ts';
import { editVersion } from '../edit-version.ts';
import { periodTypeAnswers } from '../period-type.testing.ts';
import {
  createFakeInternalRepositories,
  createRouterTestApp,
  inTestTeam,
  TEST_USER_ID,
  testActor,
  testAuthenticator,
  testAuthorization,
  unansweredDraft,
} from '../testing.ts';
import { publishingDate } from './indicator-sections.testing.ts';
import { indicatorSectionsRouter } from './indicator-sections.ts';

// The HTTP behaviour every section shares is tested in indicator-section-router.test.ts.

// Every section the router serves.
const sections = [
  agesSection,
  researchLinksSection,
  benchmarkingSection,
  calculationSection,
  confidenceIntervalsSection,
  definitionAndRationaleSection,
  formatAndSourcesSection,
  justificationsSection,
  otherCommentsSection,
  otherNotesAndCaveatsSection,
  periodTypeSection,
  polaritySection,
  publishingDateSection,
  qaConfirmationSection,
  sexGenderAndEthnicitySection,
  taggingSection,
  updateFrequencySection,
  updateSummarySection,
  valueTypeAndUnitsSection,
  varianceAndQualitySection,
];

describe('indicatorSectionsRouter', () => {
  it('serves every task but the name and the data table', () => {
    expect(sections.map(({ key }) => key).sort()).toEqual(
      indicatorTaskKeySchema.options.filter((key) => key !== 'name' && key !== 'data-table').sort(),
    );
  });

  it.each(sections)(
    'serves the $key section, answering every field as null or an empty list',
    async (section) => {
      const repositories = createFakeInternalRepositories({
        indicators: {
          ...inTestTeam,
          findDraftState: vi.fn().mockResolvedValue({ draft: unansweredDraft }),
        },
      });

      const response = await request(
        createRouterTestApp(indicatorSectionsRouter(repositories, testAuthenticator)),
      )
        .get(`/api/internal/indicators/00000000-0000-7000-8000-000000000001/${section.key}`)
        .set('Authorization', await testAuthorization(['data-publisher']));

      expect(response.status).toBe(200);
      expect(Object.keys(response.body.answers).sort()).toEqual([...section.fields.options].sort());
      for (const answer of Object.values(response.body.answers)) {
        expect(answer === null || (Array.isArray(answer) && answer.length === 0)).toBe(true);
      }
    },
  );

  it('writes the lists a section gives beside its columns', async () => {
    const ageRanges = [
      { lowerLimit: 16, lowerLimitUnit: 'years', upperLimit: null, upperLimitUnit: null },
    ];
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const repositories = createFakeInternalRepositories({
      indicators: {
        ...inTestTeam,
        updateDraft,
        findDraftState: vi.fn().mockResolvedValue({
          draft: { ...unansweredDraft, ageType: 'range', ageRanges },
        }),
      },
    });

    const response = await request(
      createRouterTestApp(indicatorSectionsRouter(repositories, testAuthenticator)),
    )
      .put('/api/internal/indicators/00000000-0000-7000-8000-000000000001/ages')
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({
        answers: {
          ageType: 'range',
          ageRanges: [
            { lowerLimit: '16', lowerLimitUnit: 'years', upperLimit: '', upperLimitUnit: '' },
          ],
          specificAge: '',
          specificAgeUnit: '',
          ageDetail: '',
        },
        version: editVersion({}),
      });

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalledWith(
      '00000000-0000-7000-8000-000000000001',
      'ages',
      {
        ageType: 'range',
        specificAge: null,
        specificAgeUnit: null,
        ageDetail: null,
      },
      { ageRanges },
      testActor(response),
      expect.objectContaining({ version: editVersion({}) }),
    );
    expect(response.body).toMatchObject({ answers: { ageType: 'range', ageRanges } });
  });
});

it.each([
  ['2020-01-01', '2020-01-01'],
  ['', null],
] as const)(
  'saves the optional publication start date through the period type task (%s)',
  async (publishedFrom, stored) => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const repositories = createFakeInternalRepositories({
      indicators: {
        ...inTestTeam,
        updateDraft,
        findDraftState: vi.fn().mockResolvedValue({ draft: unansweredDraft }),
      },
    });
    const response = await request(
      createRouterTestApp(indicatorSectionsRouter(repositories, testAuthenticator)),
    )
      .put('/api/internal/indicators/00000000-0000-7000-8000-000000000001/period-type')
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({
        answers: periodTypeAnswers({ timePeriods: ['months'], yearType: '', publishedFrom }),
        version: editVersion({}),
      });
    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalledWith(
      '00000000-0000-7000-8000-000000000001',
      'period-type',
      expect.objectContaining({ timePeriods: ['months'], yearType: null, publishedFrom: stored }),
      {},
      testActor(response),
      expect.objectContaining({ version: editVersion({}) }),
    );
  },
);

describe('the calculation section', () => {
  const path = '/api/internal/indicators/00000000-0000-7000-8000-000000000001/calculation';
  const unasked = { standardMethodUsed: '', methodology: '', calculatedByDetail: '' };

  function calculationApp(state: object, updateDraft = vi.fn().mockResolvedValue({ ok: true })) {
    const repositories = createFakeInternalRepositories({
      indicators: {
        ...inTestTeam,
        updateDraft,
        findDraftState: vi.fn().mockResolvedValue(state),
        findById: vi.fn().mockResolvedValue({ draftLocked: false }),
      },
    });
    return request(createRouterTestApp(indicatorSectionsRouter(repositories, testAuthenticator)));
  }

  const score = {
    draft: { ...unansweredDraft, valueTypeId: VALUE_TYPE_IDS.score },
    draftValueTypeName: 'Score',
  };

  it("returns the draft's value type beside the answers", async () => {
    const response = await calculationApp(score)
      .get(path)
      .set('Authorization', await testAuthorization(['data-publisher']));

    expect(response.status).toBe(200);
    expect(response.body.valueType).toEqual({ id: VALUE_TYPE_IDS.score, name: 'Score' });
  });

  it('returns no value type while the draft has none', async () => {
    const response = await calculationApp({ draft: unansweredDraft, draftValueTypeName: null })
      .get(path)
      .set('Authorization', await testAuthorization(['data-publisher']));

    expect(response.body.valueType).toBeNull();
  });

  it("judges the answers by the draft's value type", async () => {
    const updateDraft = vi.fn();
    const response = await calculationApp(score, updateDraft)
      .put(path)
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({ answers: { ...unasked, calculatedBy: 'ohid' }, version: editVersion({}) });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { methodology: 'Enter the methodology' },
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('saves who calculated the indicator before a value type is chosen', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const response = await calculationApp(
      { draft: unansweredDraft, draftValueTypeName: null },
      updateDraft,
    )
      .put(path)
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({ answers: { ...unasked, calculatedBy: 'dhsc' }, version: editVersion({}) });

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalledWith(
      '00000000-0000-7000-8000-000000000001',
      'calculation',
      {
        standardMethodUsed: null,
        methodology: null,
        calculatedBy: 'dhsc',
        calculatedByDetail: null,
      },
      {},
      testActor(response),
      expect.objectContaining({ version: editVersion({}) }),
    );
  });

  it('returns 404 for a save to an indicator with no draft', async () => {
    const response = await calculationApp({ draft: null })
      .put(path)
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({ answers: { ...unasked, calculatedBy: 'dhsc' }, version: editVersion({}) });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no_draft' });
  });
});

describe('the publishing date section', () => {
  const path = '/api/internal/indicators/00000000-0000-7000-8000-000000000001/publishing-date';
  // 09:30 BST on 14 September 2027, so 12 October is 4 weeks ahead and 9 November 8 weeks.
  const now = new Date('2027-09-14T08:30:00.000Z');
  const fourWeeksAhead = { ...publishingDate, publishingDateDay: '12', publishingDateMonth: '10' };

  function publishingDateApp(
    indicatorStatus: 'new' | 'live',
    updateDraft = vi.fn().mockResolvedValue({ ok: true }),
  ) {
    const repositories = createFakeInternalRepositories({
      indicators: {
        ...inTestTeam,
        updateDraft,
        findDraftState: vi.fn().mockResolvedValue({ draft: unansweredDraft, indicatorStatus }),
        findById: vi.fn().mockResolvedValue({ draftLocked: false }),
      },
    });
    return request(
      createRouterTestApp(indicatorSectionsRouter(repositories, testAuthenticator, () => now)),
    );
  }

  it('saves an update dated 4 weeks ahead', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const response = await publishingDateApp('live', updateDraft)
      .put(path)
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({ answers: fourWeeksAhead, version: editVersion({}) });

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalled();
  });

  it('refuses a new indicator dated 4 weeks ahead, asking for 8 weeks', async () => {
    const updateDraft = vi.fn();
    const response = await publishingDateApp('new', updateDraft)
      .put(path)
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({ answers: fourWeeksAhead, version: editVersion({}) });

    expect(response.status).toBe(400);
    expect(response.body.fieldErrors).toMatchObject({
      publishingDateDay: 'Publishing date and time must be at least 8 weeks in the future',
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });
});

describe('the QA check section', () => {
  const path = '/api/internal/indicators/00000000-0000-7000-8000-000000000001/qa-confirmation';
  const colleague = '019fa38f-073f-764e-9ac6-1c4d03b1cb99';

  function qaApp(
    draft: { createdBy: string; qaConfirmed: boolean },
    indicatorStatus: 'new' | 'live' = 'new',
    updateDraft = vi.fn().mockResolvedValue({ ok: true }),
  ) {
    const repositories = createFakeInternalRepositories({
      indicators: {
        ...inTestTeam,
        updateDraft,
        findDraftState: vi
          .fn()
          .mockResolvedValue({ draft: { ...unansweredDraft, ...draft }, indicatorStatus }),
        findById: vi.fn().mockResolvedValue({ draftLocked: false }),
      },
    });
    return request(createRouterTestApp(indicatorSectionsRouter(repositories, testAuthenticator)));
  }

  /** Saves the answer against the version of the draft's current answer, as the form does. */
  async function save(
    app: ReturnType<typeof qaApp>,
    qaConfirmed: '' | 'yes',
    ticked = false,
    authorization = testAuthorization(['data-publisher']),
  ) {
    return app
      .put(path)
      .set('Authorization', await authorization)
      .send({
        answers: { qaConfirmed },
        version: editVersion({ qaConfirmed: ticked ? 'yes' : null }),
      });
  }

  it('saves a tick from a team member who did not create the draft', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const response = await save(
      qaApp({ createdBy: colleague, qaConfirmed: false }, 'new', updateDraft),
      'yes',
    );

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalledWith(
      '00000000-0000-7000-8000-000000000001',
      'qa-confirmation',
      { qaConfirmed: true },
      {},
      testActor(response),
      expect.anything(),
    );
  });

  it.each([
    ['new', 'You created this indicator, so a different team member must do the QA check'],
    ['live', 'You created this update, so a different team member must do the QA check'],
  ] as const)('refuses a tick from the creator of a %s draft', async (status, message) => {
    const updateDraft = vi.fn();
    const response = await save(
      qaApp({ createdBy: TEST_USER_ID, qaConfirmed: false }, status, updateDraft),
      'yes',
    );

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { qaConfirmed: message },
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('refuses a tick from an editor of every indicator who is not in its team', async () => {
    const updateDraft = vi.fn();
    const response = await save(
      qaApp({ createdBy: colleague, qaConfirmed: false }, 'new', updateDraft),
      'yes',
      false,
      testAuthorization(['developers'], []),
    );

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: {
        qaConfirmed: 'Only a member of the team that owns this indicator can do the QA check',
      },
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('refuses an untick from an editor of every indicator who is not in its team', async () => {
    const updateDraft = vi.fn();
    const response = await save(
      qaApp({ createdBy: colleague, qaConfirmed: true }, 'new', updateDraft),
      '',
      true,
      testAuthorization(['developers'], []),
    );

    expect(response.status).toBe(400);
    expect(response.body.fieldErrors).toEqual({
      qaConfirmed: 'Only a member of the team that owns this indicator can do the QA check',
    });
    expect(updateDraft).not.toHaveBeenCalled();
  });

  it('saves the answer already saved from an editor outside the team', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const response = await save(
      qaApp({ createdBy: colleague, qaConfirmed: true }, 'new', updateDraft),
      'yes',
      true,
      testAuthorization(['developers'], []),
    );

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalled();
  });

  it('saves the page again for the creator once a colleague has ticked it', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const response = await save(
      qaApp({ createdBy: TEST_USER_ID, qaConfirmed: true }, 'new', updateDraft),
      'yes',
      true,
    );

    expect(response.status).toBe(200);
    expect(updateDraft).toHaveBeenCalled();
  });

  it('saves an unticked box from the creator as not done', async () => {
    const updateDraft = vi.fn().mockResolvedValue({ ok: true });
    const response = await save(
      qaApp({ createdBy: TEST_USER_ID, qaConfirmed: true }, 'new', updateDraft),
      '',
      true,
    );

    expect(response.status).toBe(200);
    expect(updateDraft.mock.calls[0]?.[2]).toEqual({ qaConfirmed: false });
  });

  it('returns whether the draft is an update beside the answer', async () => {
    const response = await qaApp({ createdBy: colleague, qaConfirmed: true }, 'live')
      .get(path)
      .set('Authorization', await testAuthorization(['data-publisher']));

    expect(response.status).toBe(200);
    expect(qaConfirmationResponseSchema.strict().parse(response.body)).toMatchObject({
      answers: { qaConfirmed: 'yes' },
      isUpdate: true,
      changeRefusal: null,
    });
  });

  it("returns the creator's refusal, as the contract declares it", async () => {
    const response = await qaApp({ createdBy: TEST_USER_ID, qaConfirmed: false })
      .get(path)
      .set('Authorization', await testAuthorization(['data-publisher']));

    expect(qaConfirmationResponseSchema.strict().parse(response.body).changeRefusal).toBe(
      'You created this indicator, so a different team member must do the QA check',
    );
  });
});
