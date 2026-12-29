import { apiContext } from '@fphd/web-server/api-context';
import {
  createFakeApiClient,
  type FakeApiClient,
  noContent,
  refused,
} from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { flashedResponse, redirectWithFlash, withFlashStorage } from '../flash.testing.ts';
import { addIntent, removeIntent } from '../form/list-form.ts';
import { NO_PAGE_CONTENT, SHOWN_VERSION } from '../testing.ts';
import {
  HIGHLIGHT_UNANSWERED,
  loadTaggedIndicator,
  loadTagIndicators,
  setIndicatorHighlight,
  submitTagIndicators,
  TAG_CHOICES_CHANGED,
  UNTAG_LAST_TOPIC,
  UNTAG_UNANSWERED,
  untagIndicator,
} from './indicator-loader.ts';
import {
  NO_SUBTOPIC,
  NO_TAGS,
  SELECT_SUBTOPIC,
  TAGGED_INDICATOR_FIELD,
  TAGGED_SUBTOPIC_FIELD,
} from './tag-form.ts';

const TOPIC_ID = '00000000-0000-7000-8000-000000000001';
const TOPIC = `/api/internal/topics/${TOPIC_ID}` as const;
const PAGE = `https://internal.test/manage/topics/${TOPIC_ID}/indicators/tag`;
const TAB = `/manage/topics/${TOPIC_ID}?tab=indicators`;

const asthma = { id: '00000000-0000-7000-8000-000000000011', name: 'Asthma admissions' };
const pollution = { id: '00000000-0000-7000-8000-000000000012', name: 'Air pollution' };
const pollen = {
  id: '00000000-0000-7000-8000-000000000021',
  slug: 'pollen',
  title: 'Pollen',
  version: SHOWN_VERSION,
};

const overview = {
  id: TOPIC_ID,
  slug: 'air-quality',
  title: 'Air quality',
  status: 'draft',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  lastEditedBy: 'Alex Morgan',
  version: SHOWN_VERSION,
  subtopics: [pollen],
  pageContent: NO_PAGE_CONTENT,
};

/** The API as the tag page reads it: the topic with one sub-topic, and two indicators to offer. */
function tagApi(answers: Parameters<typeof createFakeApiClient>[0] = {}): FakeApiClient {
  return createFakeApiClient({
    [`GET ${TOPIC}`]: overview,
    [`GET ${TOPIC}/taggable-indicators`]: { indicators: [asthma, pollution] },
    ...answers,
  });
}

async function respond(
  handler: (args: never) => Promise<unknown>,
  api: FakeApiClient,
  request: Request,
  params: Record<string, string> = { id: TOPIC_ID },
) {
  const context = withFlashStorage(new RouterContextProvider());
  context.set(apiContext, api);
  let outcome: unknown;
  const response = await flashedResponse(context, request, async () => {
    outcome = await handler({ context, params, request } as never);
    return outcome;
  });
  return { outcome, response };
}

function post(url: string, entries: [string, string][]): Request {
  const body = new URLSearchParams();
  for (const [name, value] of entries) body.append(name, value);
  return new Request(url, { method: 'POST', body });
}

describe('loadTagIndicators', () => {
  it("offers the topic's sub-topics and the indicators it lacks, with nothing added", async () => {
    const { outcome } = await respond(loadTagIndicators, tagApi(), new Request(PAGE));

    expect(outcome).toEqual({
      topic: { id: TOPIC_ID, title: 'Air quality' },
      subtopics: [{ id: pollen.id, title: 'Pollen' }],
      taggable: [asthma, pollution],
      values: NO_TAGS,
    });
  });

  it('answers a malformed topic id with a 404 rather than calling the API', async () => {
    const { response } = await respond(
      loadTagIndicators,
      createFakeApiClient(),
      new Request(PAGE),
      { id: 'not-a-uuid' },
    );

    expect(response.status).toBe(404);
  });
});

describe('submitTagIndicators', () => {
  const listed: [string, string][] = [
    [TAGGED_INDICATOR_FIELD, asthma.id],
    [TAGGED_SUBTOPIC_FIELD, pollen.id],
  ];

  it('adds the chosen indicator to the list without saving', async () => {
    const api = tagApi();
    const { outcome } = await respond(
      submitTagIndicators,
      api,
      post(PAGE, [
        ['intent', addIntent()],
        ['addIndicator', pollution.id],
        ['addSubtopic', NO_SUBTOPIC],
        ...listed,
      ]),
    );

    expect(outcome).toMatchObject({
      values: {
        tags: [
          { indicatorId: asthma.id, subtopicId: pollen.id },
          { indicatorId: pollution.id, subtopicId: null },
        ],
      },
      fieldErrors: {},
      choices: { taggable: [asthma, pollution] },
      focus: { on: 'picker' },
    });
    expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([]);
  });

  it('removes an indicator from the list without saving', async () => {
    const { outcome } = await respond(
      submitTagIndicators,
      tagApi(),
      post(PAGE, [['intent', removeIntent(0)], ...listed]),
    );

    expect(outcome).toMatchObject({ values: { tags: [] }, focus: { on: 'picker' } });
  });

  it('says so when an Add leaves out a row whose sub-topic has been removed', async () => {
    const { outcome } = await respond(
      submitTagIndicators,
      tagApi({ [`GET ${TOPIC}`]: { ...overview, subtopics: [] } }),
      post(PAGE, [['intent', addIntent()], ['addIndicator', pollution.id], ...listed]),
    );

    expect(outcome).toMatchObject({
      values: { tags: [{ indicatorId: pollution.id, subtopicId: null }] },
      formError: TAG_CHOICES_CHANGED,
    });
  });

  it('saves nothing and shows the list without a row whose sub-topic has been removed', async () => {
    const api = tagApi({ [`GET ${TOPIC}`]: { ...overview, subtopics: [] } });
    const { outcome } = await respond(
      submitTagIndicators,
      api,
      post(PAGE, [...listed, [TAGGED_INDICATOR_FIELD, pollution.id], [TAGGED_SUBTOPIC_FIELD, '']]),
    );

    expect(outcome).toMatchObject({
      values: { tags: [{ indicatorId: pollution.id, subtopicId: null }] },
      formError: TAG_CHOICES_CHANGED,
    });
    expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([]);
  });

  it('tags the list, taking in a choice not yet added, then returns to the tab', async () => {
    const api = tagApi({ [`POST ${TOPIC}/indicators`]: { tagged: 2 } });

    const { response } = await respond(
      submitTagIndicators,
      api,
      post(PAGE, [...listed, ['addIndicator', pollution.id], ['addSubtopic', NO_SUBTOPIC]]),
    );

    expect(api.calls).toContainEqual({
      method: 'POST',
      path: `${TOPIC}/indicators`,
      body: {
        tags: [
          { indicatorId: asthma.id, subtopicId: pollen.id },
          { indicatorId: pollution.id, subtopicId: null },
        ],
      },
    });
    expect(await redirectWithFlash(response)).toEqual({
      status: 302,
      location: TAB,
      flash: 'indicators-tagged',
    });
  });

  it.each([
    [1, 'indicator-tagged'],
    [0, 'topic-unchanged'],
  ])('says so when %i indicator was tagged', async (tagged, flash) => {
    const { response } = await respond(
      submitTagIndicators,
      tagApi({ [`POST ${TOPIC}/indicators`]: { tagged } }),
      post(PAGE, listed),
    );

    expect((await redirectWithFlash(response)).flash).toBe(flash);
  });

  it('returns to the tab, saving nothing, when Continue is pressed with an empty list', async () => {
    const api = tagApi();
    const { response } = await respond(submitTagIndicators, api, post(PAGE, []));

    expect(await redirectWithFlash(response)).toEqual({
      status: 302,
      location: TAB,
      flash: undefined,
    });
    expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([]);
  });

  it('asks again for a chosen indicator whose sub-topic question was not answered', async () => {
    const { outcome } = await respond(
      submitTagIndicators,
      tagApi(),
      post(PAGE, [['addIndicator', pollution.id]]),
    );

    expect(outcome).toMatchObject({ fieldErrors: { addSubtopic: SELECT_SUBTOPIC } });
  });

  it.each([
    ['a sub-topic removed', { error: 'unknown_subtopic' }],
    ['an indicator no longer published', { error: 'not_published', indicatorIds: [asthma.id] }],
  ])('re-renders the list with a message when the API refuses %s', async (_case, error) => {
    const { outcome } = await respond(
      submitTagIndicators,
      tagApi({ [`POST ${TOPIC}/indicators`]: refused(409, error) }),
      post(PAGE, listed),
    );

    expect(outcome).toMatchObject({
      values: { tags: [{ indicatorId: asthma.id, subtopicId: pollen.id }] },
      formError: TAG_CHOICES_CHANGED,
    });
  });
});

/** The indicators as the Indicators tab lists them, with whether each is highlighted. */
const taggedAsthma = { ...asthma, highlighted: false };
const taggedPollution = { ...pollution, highlighted: true };

describe('the untag page', () => {
  const INDICATOR = `${TOPIC}/indicators/${asthma.id}` as const;
  const UNTAG = `https://internal.test/manage/topics/${TOPIC_ID}/indicators/${asthma.id}/untag`;
  const params = { id: TOPIC_ID, indicatorId: asthma.id };

  function untagApi(answers: Parameters<typeof createFakeApiClient>[0] = {}) {
    return createFakeApiClient({
      [`GET ${TOPIC}`]: overview,
      [`GET ${TOPIC}/indicators`]: { indicators: [taggedPollution, taggedAsthma] },
      ...answers,
    });
  }

  it('names the indicator to untag', async () => {
    const { outcome } = await respond(loadTaggedIndicator, untagApi(), new Request(UNTAG), params);

    expect(outcome).toEqual({
      topic: { id: TOPIC_ID, title: 'Air quality' },
      indicator: taggedAsthma,
    });
  });

  it('returns to the tab when the topic no longer has the indicator', async () => {
    const { response } = await respond(
      loadTaggedIndicator,
      untagApi({ [`GET ${TOPIC}/indicators`]: { indicators: [taggedPollution] } }),
      new Request(UNTAG),
      params,
    );

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(TAB);
  });

  it('answers a malformed indicator id with a 404 rather than calling the API', async () => {
    const { response } = await respond(
      loadTaggedIndicator,
      createFakeApiClient(),
      new Request(UNTAG),
      { id: TOPIC_ID, indicatorId: 'not-a-uuid' },
    );

    expect(response.status).toBe(404);
  });

  it('untags on Yes and returns to the tab with a flash', async () => {
    const api = untagApi({ [`DELETE ${INDICATOR}`]: noContent });

    const { response } = await respond(
      untagIndicator,
      api,
      post(UNTAG, [['untag', 'yes']]),
      params,
    );

    expect(api.calls).toEqual([{ method: 'DELETE', path: INDICATOR }]);
    expect(await redirectWithFlash(response)).toEqual({
      status: 302,
      location: TAB,
      flash: 'indicator-untagged',
    });
  });

  it('says nothing changed when another admin untagged it first', async () => {
    const { response } = await respond(
      untagIndicator,
      untagApi({ [`DELETE ${INDICATOR}`]: refused(409, { error: 'not_tagged' }) }),
      post(UNTAG, [['untag', 'yes']]),
      params,
    );

    expect(await redirectWithFlash(response)).toEqual({
      status: 302,
      location: TAB,
      flash: 'topic-unchanged',
    });
  });

  it("asks again, saying why, when the topic is the indicator's only one", async () => {
    const { outcome } = await respond(
      untagIndicator,
      untagApi({ [`DELETE ${INDICATOR}`]: refused(409, { error: 'last_topic' }) }),
      post(UNTAG, [['untag', 'yes']]),
      params,
    );

    expect(outcome).toEqual({ fieldErrors: { untag: UNTAG_LAST_TOPIC } });
  });

  it('returns to the tab on No without calling the API', async () => {
    const api = untagApi();

    const { response } = await respond(untagIndicator, api, post(UNTAG, [['untag', 'no']]), params);

    expect(api.calls).toEqual([]);
    expect(response.headers.get('Location')).toBe(TAB);
  });

  it('asks again when neither answer was chosen', async () => {
    const { outcome } = await respond(untagIndicator, untagApi(), post(UNTAG, []), params);

    expect(outcome).toEqual({ fieldErrors: { untag: UNTAG_UNANSWERED } });
  });
});

describe('the highlight action', () => {
  const HIGHLIGHT = `${TOPIC}/indicators/${asthma.id}/highlight` as const;
  const PAGE_URL = `https://internal.test/manage/topics/${TOPIC_ID}/indicators/${asthma.id}/highlight`;
  const params = { id: TOPIC_ID, indicatorId: asthma.id };

  it.each([
    ['highlight', true, 'indicator-highlighted'],
    ['unhighlight', false, 'indicator-unhighlighted'],
  ] as const)(
    '%ss on Yes and returns to the tab with a flash',
    async (change, highlighted, flash) => {
      const api = createFakeApiClient({ [`PUT ${HIGHLIGHT}`]: { changed: true } });

      const { response } = await respond(
        setIndicatorHighlight,
        api,
        post(PAGE_URL, [
          ['change', change],
          ['highlight', 'yes'],
        ]),
        params,
      );

      expect(api.calls).toEqual([{ method: 'PUT', path: HIGHLIGHT, body: { highlighted } }]);
      expect(await redirectWithFlash(response)).toEqual({ status: 302, location: TAB, flash });
    },
  );

  it.each([
    ['it already stood as asked', { changed: false }],
    ['the topic no longer has the indicator', refused(409, { error: 'not_tagged' })],
  ])('says nothing changed when %s', async (_case, answer) => {
    const { response } = await respond(
      setIndicatorHighlight,
      createFakeApiClient({ [`PUT ${HIGHLIGHT}`]: answer }),
      post(PAGE_URL, [
        ['change', 'highlight'],
        ['highlight', 'yes'],
      ]),
      params,
    );

    expect((await redirectWithFlash(response)).flash).toBe('topic-unchanged');
  });

  it('returns to the tab on No without calling the API', async () => {
    const api = createFakeApiClient();
    const { response } = await respond(
      setIndicatorHighlight,
      api,
      post(PAGE_URL, [
        ['change', 'highlight'],
        ['highlight', 'no'],
      ]),
      params,
    );

    expect(api.calls).toEqual([]);
    expect(await redirectWithFlash(response)).toEqual({
      status: 302,
      location: TAB,
      flash: undefined,
    });
  });

  it('asks again when neither answer was chosen', async () => {
    const { outcome } = await respond(
      setIndicatorHighlight,
      createFakeApiClient(),
      post(PAGE_URL, [['change', 'highlight']]),
      params,
    );

    expect(outcome).toEqual({ fieldErrors: { highlight: HIGHLIGHT_UNANSWERED } });
  });

  it('answers a form without the change it asked about with a 400', async () => {
    const { response } = await respond(
      setIndicatorHighlight,
      createFakeApiClient(),
      post(PAGE_URL, [['highlight', 'yes']]),
      params,
    );

    expect(response.status).toBe(400);
  });
});
