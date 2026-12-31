import type { TagOptions } from '@fphd/internal-api-features/contract';
import { apiContext } from '@fphd/web-server/api-context';
import {
  createFakeApiClient,
  type FakeApiCall,
  type FakeApiClient,
  refused,
} from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { addIntent, removeIntent } from '../form/list-form.ts';
import { SAVED_VERSION, SHOWN_VERSION } from '../testing.ts';
import { loadTagging, submitTagging } from './loader.ts';

const id = '00000000-0000-7000-8000-000000000001';
const sectionPath = `/api/internal/indicators/${id}/tagging`;
const tagsPath = '/api/internal/tags';

const dental = '019fa38f-073f-764e-9ac6-1c4d03b10001';
const cancer = '019fa38f-073f-764e-9ac6-1c4d03b10002';
const type = '019fa38f-073f-764e-9ac6-1c4d03b10003';
const lifeStage = '019fa38f-073f-764e-9ac6-1c4d03b10004';
const allCancers = '019fa38f-073f-764e-9ac6-1c4d03b10005';
const bowelCancer = '019fa38f-073f-764e-9ac6-1c4d03b10006';
const riskFactor = '019fa38f-073f-764e-9ac6-1c4d03b10007';

const options: TagOptions = {
  topics: [
    { id: cancer, name: 'Cancer', live: true },
    { id: dental, name: 'Dental and oral health', live: true },
  ],
  subtopics: [
    { id: allCancers, name: 'All cancers', topicId: cancer },
    { id: bowelCancer, name: 'Bowel cancer', topicId: cancer },
  ],
  indicatorTypes: [{ id: type, name: 'Outcome' }],
  frameworks: [],
  lifeStages: [{ id: lifeStage, name: 'Children (0 to 15 years old)' }],
  riskFactors: [{ id: riskFactor, name: 'Gambling' }],
};

const nothingChosen = {
  addTopic: '',
  addSubtopic: '',
  addFramework: '',
  addLifeStage: '',
  addRiskFactor: '',
};

function context(api: FakeApiClient) {
  const provider = new RouterContextProvider();
  provider.set(apiContext, api);
  return provider;
}

function load(indicatorId: string, api: FakeApiClient) {
  return loadTagging({
    context: context(api),
    params: { id: indicatorId },
    request: new Request(`https://internal.test/publish/indicators/${indicatorId}/tagging`),
  } as never);
}

/** The API offering the tags, and answering any other calls the test stubs. */
function apiWith(stubs: Parameters<typeof createFakeApiClient>[0] = {}) {
  return createFakeApiClient({ [`GET ${tagsPath}`]: options, ...stubs });
}

function submit(fields: [string, string][], api = apiWith()) {
  return submitTagging({
    context: context(api),
    params: { id },
    request: new Request(`https://internal.test/publish/indicators/${id}/tagging`, {
      method: 'POST',
      body: new URLSearchParams([...fields, ['version', SHOWN_VERSION]]),
    }),
  } as never);
}

function isRedirectToTaskList(outcome: unknown) {
  return (
    outcome instanceof Response &&
    outcome.status === 302 &&
    outcome.headers.get('location') === `/publish/indicators/${id}/task-list`
  );
}

/** Answers a save as the API does, which keeps a designation beside a "yes" alone. */
function savedTagging(call: FakeApiCall) {
  const { answers } = call.body as { answers: Record<string, unknown> };
  const { hasOfficialStatistics, officialStatisticsDesignation: designation } = answers;
  return {
    answers: {
      ...answers,
      officialStatisticsDesignation: hasOfficialStatistics === 'yes' ? designation || null : null,
    },
    version: SAVED_VERSION,
  };
}

/** Whether the action saved nothing: it read the tags offered and sent no answers. */
function savedNothing(api: FakeApiClient) {
  return api.calls.every(({ method }) => method === 'GET');
}

const answered: [string, string][] = [
  ['topicIds', dental],
  ['indicatorTypeIds', type],
  ['hasFramework', 'no'],
  ['hasLifeStage', 'no'],
  ['hasRiskFactor', 'no'],
  ['hasOfficialStatistics', 'no'],
];

describe('loadTagging', () => {
  it("fills the form with the draft's tags and offers every tag", async () => {
    const api = apiWith({
      [`GET ${sectionPath}`]: {
        answers: {
          topicIds: [cancer],
          subtopicIds: [allCancers],
          indicatorTypeIds: [],
          hasFramework: null,
          frameworkIds: [],
          phofIndicatorNumber: null,
          hasLifeStage: 'yes',
          lifeStageIds: [lifeStage],
          hasRiskFactor: 'no',
          riskFactorIds: [],
          hasOfficialStatistics: 'yes',
          officialStatisticsDesignation: 'official-statistics',
        },
        version: SHOWN_VERSION,
      },
    });

    const outcome = await load(id, api);

    expect(api.calls.map(({ path }) => path).sort()).toEqual([sectionPath, tagsPath]);
    expect(outcome).toEqual({
      id,
      options,
      values: {
        topicIds: [cancer],
        subtopicIds: [allCancers],
        indicatorTypeIds: [],
        hasFramework: '',
        frameworkIds: [],
        phofIndicatorNumber: '',
        hasLifeStage: 'yes',
        lifeStageIds: [lifeStage],
        hasRiskFactor: 'no',
        riskFactorIds: [],
        hasOfficialStatistics: 'yes',
        officialStatisticsDesignation: 'official-statistics',
        ...nothingChosen,
      },
      version: SHOWN_VERSION,
    });
  });

  it('answers 404 to a malformed id without asking the API for anything', async () => {
    const api = createFakeApiClient();

    await expect(load('108', api)).rejects.toSatisfy(
      (error) => error instanceof Response && error.status === 404,
    );
    expect(api.calls).toEqual([]);
  });
});

describe('submitTagging', () => {
  it('adds a chosen topic without subtopics to the list without saving anything', async () => {
    const api = apiWith();

    const outcome = await submit(
      [
        ['topicIds', cancer],
        ['subtopicIds', allCancers],
        ['addTopic', dental],
        ['intent', addIntent('topicIds')],
      ],
      api,
    );

    expect(outcome).toMatchObject({
      values: { topicIds: [cancer, dental], subtopicIds: [allCancers], addTopic: '' },
      fieldErrors: {},
      focus: { on: 'picker', list: 'topicIds' },
    });
    expect(savedNothing(api)).toBe(true);
  });

  it('keeps a chosen topic with subtopics chosen, so the page asks for one', async () => {
    const outcome = await submit([
      ['addTopic', cancer],
      ['intent', addIntent('topicIds')],
    ]);

    expect(outcome).toMatchObject({
      values: { topicIds: [], addTopic: cancer, addSubtopic: '' },
      fieldErrors: {},
    });
  });

  it('adds a topic and its subtopic together', async () => {
    const outcome = await submit([
      ['topicIds', cancer],
      ['subtopicIds', allCancers],
      ['addTopic', cancer],
      ['addSubtopic', bowelCancer],
      ['intent', addIntent('subtopicIds')],
    ]);

    expect(outcome).toMatchObject({
      values: {
        topicIds: [cancer],
        subtopicIds: [allCancers, bowelCancer],
        addTopic: '',
        addSubtopic: '',
      },
      fieldErrors: {},
    });
  });

  it('adds a topic alone when "No sub-topic" is chosen under it', async () => {
    const outcome = await submit([
      ['addTopic', cancer],
      ['addSubtopic', `none:${cancer}`],
      ['intent', addIntent('subtopicIds')],
    ]);

    expect(outcome).toMatchObject({
      values: { topicIds: [cancer], subtopicIds: [], addTopic: '', addSubtopic: '' },
      fieldErrors: {},
    });
  });

  it('refuses a "No sub-topic" left chosen for another topic', async () => {
    const outcome = await submit([
      ['addTopic', cancer],
      ['addSubtopic', 'none:019fa38f-073f-764e-9ac6-1c4d03b10009'],
      ['intent', addIntent('subtopicIds')],
    ]);

    expect(outcome).toMatchObject({
      values: { topicIds: [], addTopic: cancer },
      fieldErrors: { addSubtopic: 'Select a subtopic for Cancer' },
    });
  });

  it('asks for a subtopic when Add topic and subtopic is pressed with none chosen', async () => {
    const outcome = await submit([
      ['addTopic', cancer],
      ['intent', addIntent('subtopicIds')],
    ]);

    expect(outcome).toMatchObject({
      values: { addTopic: cancer },
      fieldErrors: { addSubtopic: 'Select a subtopic for Cancer' },
    });
  });

  it('answers "Yes" when a risk factor is added', async () => {
    const outcome = await submit([
      ['addRiskFactor', riskFactor],
      ['intent', addIntent('riskFactorIds')],
    ]);

    expect(outcome).toMatchObject({
      values: { hasRiskFactor: 'yes', riskFactorIds: [riskFactor] },
    });
  });

  it('adds a tag once, however often it is chosen', async () => {
    const outcome = await submit([
      ['topicIds', dental],
      ['addTopic', dental],
      ['intent', addIntent('topicIds')],
    ]);

    expect(outcome).toMatchObject({ values: { topicIds: [dental] } });
  });

  it('asks for a tag when Add is pressed with none chosen, moving focus nowhere', async () => {
    const outcome = await submit([['intent', addIntent('frameworkIds')]]);
    expect(outcome).toMatchObject({
      fieldErrors: { addFramework: 'Select a framework or programme' },
    });
    expect(outcome).not.toHaveProperty('focus');
    await expect(submit([['intent', addIntent('topicIds')]])).resolves.toMatchObject({
      fieldErrors: { addTopic: 'Select a topic' },
    });
  });

  it('asks for a topic when the one sent is not live, as the page does not offer it', async () => {
    const retired = '019fa38f-073f-764e-9ac6-1c4d03b10008';
    const api = apiWith({
      [`GET ${tagsPath}`]: {
        ...options,
        topics: [...options.topics, { id: retired, name: 'Retired', live: false }],
      },
    });

    const outcome = await submit(
      [
        ['addTopic', retired],
        ['intent', addIntent('topicIds')],
      ],
      api,
    );

    expect(outcome).toMatchObject({ fieldErrors: { addTopic: 'Select a topic' } });
  });

  it('keeps the measure type chosen when a tag is added', async () => {
    const outcome = await submit([
      ['indicatorTypeIds', type],
      ['addTopic', dental],
      ['intent', addIntent('topicIds')],
    ]);

    expect(outcome).toMatchObject({ values: { indicatorTypeIds: [type], topicIds: [dental] } });
  });

  it('removes a tag without saving anything', async () => {
    const api = apiWith();

    const outcome = await submit(
      [
        ['topicIds', dental],
        ['topicIds', cancer],
        ['subtopicIds', allCancers],
        ['intent', removeIntent(0, 'topicIds')],
      ],
      api,
    );

    expect(outcome).toMatchObject({
      values: { topicIds: [cancer], subtopicIds: [allCancers] },
      fieldErrors: {},
      focus: { on: 'picker', list: 'topicIds' },
    });
    expect(savedNothing(api)).toBe(true);
  });

  it('removes a topic with its last subtopic, and keeps it beside another of its own', async () => {
    const both: [string, string][] = [
      ['topicIds', cancer],
      ['subtopicIds', allCancers],
      ['subtopicIds', bowelCancer],
    ];

    await expect(
      submit([...both, ['intent', removeIntent(0, 'subtopicIds')]]),
    ).resolves.toMatchObject({ values: { topicIds: [cancer], subtopicIds: [bowelCancer] } });
    await expect(
      submit([
        ['topicIds', cancer],
        ['subtopicIds', allCancers],
        ['intent', removeIntent(0, 'subtopicIds')],
      ]),
    ).resolves.toMatchObject({ values: { topicIds: [], subtopicIds: [] } });
  });

  it('saves the answers on Continue, taking in a tag chosen but not added', async () => {
    const api = apiWith({ [`PUT ${sectionPath}`]: savedTagging });

    const outcome = await submit(
      [...answered, ['addTopic', cancer], ['addSubtopic', allCancers]],
      api,
    );

    expect(api.calls.find(({ method }) => method === 'PUT')?.body).toEqual({
      answers: {
        topicIds: [dental, cancer],
        subtopicIds: [allCancers],
        indicatorTypeIds: [type],
        hasFramework: 'no',
        frameworkIds: [],
        phofIndicatorNumber: '',
        hasLifeStage: 'no',
        lifeStageIds: [],
        hasRiskFactor: 'no',
        riskFactorIds: [],
        hasOfficialStatistics: 'no',
        officialStatisticsDesignation: '',
      },
      version: SHOWN_VERSION,
    });
    expect(outcome).toSatisfy(isRedirectToTaskList);
  });

  it('takes in on Continue a topic chosen with "No sub-topic", with no subtopic', async () => {
    const api = apiWith({ [`PUT ${sectionPath}`]: savedTagging });

    await submit([...answered, ['addTopic', cancer], ['addSubtopic', `none:${cancer}`]], api);

    expect(api.calls.find(({ method }) => method === 'PUT')?.body).toMatchObject({
      answers: { topicIds: [dental, cancer], subtopicIds: [] },
    });
  });

  it('refuses on Continue a chosen topic that is no longer live', async () => {
    const retired = '019fa38f-073f-764e-9ac6-1c4d03b10008';
    const api = apiWith({
      [`GET ${tagsPath}`]: {
        ...options,
        topics: [...options.topics, { id: retired, name: 'Retired', live: false }],
      },
    });

    const outcome = await submit([...answered, ['addTopic', retired]], api);

    expect(outcome).toMatchObject({ fieldErrors: { addTopic: 'Select a topic' } });
    expect(savedNothing(api)).toBe(true);
  });

  it('refuses on Continue a topic chosen without the subtopic it needs', async () => {
    const api = apiWith();

    const outcome = await submit([...answered, ['addTopic', cancer]], api);

    expect(outcome).toMatchObject({
      values: { addTopic: cancer },
      fieldErrors: { addSubtopic: 'Select a subtopic for Cancer' },
    });
    expect(savedNothing(api)).toBe(true);
  });

  it('refuses that topic along with every other refusal, without asking for a topic', async () => {
    const outcome = await submit([
      ['addTopic', cancer],
      ['hasFramework', 'no'],
      ['hasLifeStage', 'no'],
      ['addRiskFactor', riskFactor],
    ]);

    expect(outcome).toMatchObject({
      values: { addTopic: cancer, riskFactorIds: [riskFactor], addRiskFactor: '' },
      fieldErrors: {
        addSubtopic: 'Select a subtopic for Cancer',
        indicatorTypeIds: 'Select a measure type',
        hasRiskFactor: 'Select whether this indicator includes a risk factor',
      },
    });
    expect(outcome).not.toHaveProperty('fieldErrors.topicIds');
  });

  it('asks for a measure type when its select is left on the prompt', async () => {
    const api = apiWith();

    const outcome = await submit(
      [...answered.filter(([name]) => name !== 'indicatorTypeIds'), ['indicatorTypeIds', '']],
      api,
    );

    expect(outcome).toMatchObject({
      values: { indicatorTypeIds: [] },
      fieldErrors: { indicatorTypeIds: 'Select a measure type' },
    });
    expect(savedNothing(api)).toBe(true);
  });

  it('leaves out a risk factor chosen beside "No"', async () => {
    const api = apiWith({ [`PUT ${sectionPath}`]: savedTagging });

    await submit([...answered, ['addRiskFactor', riskFactor]], api);

    expect(api.calls.find(({ method }) => method === 'PUT')?.body).toMatchObject({
      answers: { hasRiskFactor: 'no', riskFactorIds: [] },
    });
  });

  it('saves nothing while the answers are refused', async () => {
    const api = apiWith();

    const outcome = await submit([['hasLifeStage', 'yes']], api);

    expect(outcome).toEqual({
      values: {
        topicIds: [],
        subtopicIds: [],
        indicatorTypeIds: [],
        hasFramework: '',
        frameworkIds: [],
        phofIndicatorNumber: '',
        hasLifeStage: 'yes',
        lifeStageIds: [],
        hasRiskFactor: '',
        riskFactorIds: [],
        hasOfficialStatistics: '',
        officialStatisticsDesignation: '',
        ...nothingChosen,
      },
      fieldErrors: {
        topicIds: 'Select at least one topic',
        indicatorTypeIds: 'Select a measure type',
        hasFramework: 'Select whether this indicator is part of a framework or programme',
        lifeStageIds: 'Select at least one life stage',
        hasRiskFactor: 'Select whether this indicator includes a risk factor',
        hasOfficialStatistics:
          'Select whether this indicator has an official statistics designation',
      },
      version: SHOWN_VERSION,
    });
    expect(savedNothing(api)).toBe(true);
  });

  it('shows a tag the API no longer offers as refused', async () => {
    const api = apiWith({
      [`PUT ${sectionPath}`]: refused(400, {
        error: 'validation_failed',
        fieldErrors: { topicIds: 'Select a topic from the list' },
      }),
    });

    await expect(submit(answered, api)).resolves.toMatchObject({
      fieldErrors: { topicIds: 'Select a topic from the list' },
    });
  });
});
