import { apiContext } from '@fphd/web-server/api-context';
import {
  createFlashSessionStorage,
  flashMiddleware,
  setFlashStorage,
} from '@fphd/web-server/flash';
import {
  createFakeApiClient,
  type FakeApiClient,
  fails,
  noContent,
  refused,
} from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { FORM_NOT_SAVED } from '../form/form-refusal.ts';
import { NO_PAGE_CONTENT, SHOWN_VERSION } from '../testing.ts';
import { REMOVE_SUBTOPIC_UNANSWERED, statusChangeUnanswered } from './form.ts';
import {
  changeTopicStatus,
  createSubtopic,
  createTopic,
  loadAdminSubtopic,
  loadAdminTopic,
  loadAdminTopics,
  loadAdminTopicToEdit,
  loadTopicStatusChange,
  publishTopic,
  removeSubtopic,
  SUBTOPIC_CHANGED,
  saveSubtopic,
  saveTopic,
  TOPIC_CHANGED,
} from './loader.ts';
import { subtopicsTabPath, topicOverviewPath } from './paths.ts';

const flashStorage = createFlashSessionStorage({
  audience: 'internal',
  secret: 'a-web-session-secret-that-is-long-enough-for-tests',
  secure: false,
});

const topic = {
  id: '00000000-0000-7000-8000-000000000001',
  slug: 'air-quality',
  title: 'Air quality',
  status: 'live',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  version: SHOWN_VERSION,
};

/** The topic as its own pages read it, with whoever last changed it. */
const detail = { ...topic, lastEditedBy: 'Alex Morgan' };

/** The topic as the list answers it, without what only its own page shows. */
const listed = {
  id: topic.id,
  slug: topic.slug,
  title: topic.title,
  status: topic.status,
  createdAt: topic.createdAt,
  updatedAt: topic.updatedAt,
  lastEditedBy: detail.lastEditedBy,
};

/** The topic as its overview reads it, with its sub-topics. */
const overview = { ...detail, subtopics: [], pageContent: NO_PAGE_CONTENT };

const subtopic = {
  id: '00000000-0000-7000-8000-000000000002',
  slug: 'pollen',
  title: 'Pollen',
  version: SHOWN_VERSION,
};

/** The topic's overview with one sub-topic, which the sub-topic pages read. */
const withSubtopic = { ...overview, subtopics: [subtopic] };

/** The overview's Indicators tab with nothing tagged. */
const noIndicators = { indicators: [] };

const valid = { title: 'Air quality' };

const TOPICS = '/api/internal/topics';
const TOPIC = `/api/internal/topics/${topic.id}` as const;

function createContext(api: FakeApiClient): RouterContextProvider {
  const context = new RouterContextProvider();
  context.set(apiContext, api);
  setFlashStorage(context, flashStorage);
  return context;
}

interface RunOptions {
  context: RouterContextProvider;
  cookie?: string;
  method?: 'GET' | 'POST';
  body?: Record<string, string>;
  params?: Record<string, string>;
  /** The query string, such as the Indicators tab's search. */
  query?: string;
}

/**
 * Loaders and the action are run through the flash middleware here because they are in the
 * app: the flash they read and write only exists inside it, and a message becomes a
 * `Set-Cookie` only because the middleware commits it onto the response.
 */
async function run<T>(
  handler: (args: never) => Promise<T>,
  { context, cookie, method = 'GET', body, params = {}, query = '' }: RunOptions,
): Promise<{ outcome: T; response: Response }> {
  const request = new Request(`https://internal.test${topicOverviewPath(topic.id)}${query}`, {
    method,
    ...(body === undefined ? {} : { body: new URLSearchParams(body) }),
    ...(cookie === undefined ? {} : { headers: { Cookie: cookie } }),
  });
  const args = { context, params, pattern: '/', request, url: new URL(request.url) };

  let outcome: T | undefined;
  let produced = false;

  const response = await flashMiddleware(args as never, async () => {
    outcome = await handler(args as never);
    produced = true;
    return outcome instanceof Response ? outcome : new Response('rendered');
  });

  if (!produced) throw new Error('The handler produced nothing');
  if (!(response instanceof Response)) throw new Error('The middleware returned no response');

  return { outcome: outcome as T, response };
}

/** The cookie the browser would send back after a response set one. */
function cookieFrom(response: Response): string {
  return response.headers.getSetCookie().at(-1)?.split(';', 1)[0] ?? '';
}

describe('loadAdminTopics', () => {
  it('asks the internal listing endpoint for every topic', async () => {
    const api = createFakeApiClient({ [`GET ${TOPICS}`]: [listed] });

    const { outcome } = await run(loadAdminTopics, { context: createContext(api) });

    expect(outcome.topics).toEqual([listed]);
  });

  it('leaves the flash for the next attempt when the API fails', async () => {
    const { response: written } = await run(createTopic, {
      context: createContext(createFakeApiClient({ [`POST ${TOPICS}`]: { topic } })),
      method: 'POST',
      body: valid,
    });
    const failing = createFakeApiClient({
      [`GET ${TOPICS}`]: fails(new Response('Bad Gateway', { status: 502 })),
    });

    await expect(
      run(loadAdminTopics, { context: createContext(failing), cookie: cookieFrom(written) }),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof Response && !error.headers.has('Set-Cookie'),
    );
  });
});

describe('loadAdminTopic', () => {
  it('fetches the topic by id', async () => {
    const { outcome } = await run(loadAdminTopic, {
      context: createContext(
        createFakeApiClient({
          [`GET ${TOPIC}`]: overview,
          [`GET ${TOPIC}/indicators`]: noIndicators,
        }),
      ),
      params: { id: topic.id },
    });

    expect(outcome.topic).toEqual(overview);
    expect(outcome.notification).toBeUndefined();
  });

  const tagged = [
    {
      id: '00000000-0000-7000-8000-000000000011',
      name: 'Asthma admissions, under 19s',
      highlighted: true,
    },
    {
      id: '00000000-0000-7000-8000-000000000012',
      name: 'Air pollution: fine particulate matter',
      highlighted: false,
    },
  ];

  it('lists the indicators tagged to the topic, with how many there are', async () => {
    const { outcome } = await run(loadAdminTopic, {
      context: createContext(
        createFakeApiClient({
          [`GET ${TOPIC}`]: overview,
          [`GET ${TOPIC}/indicators`]: { indicators: tagged },
        }),
      ),
      params: { id: topic.id },
    });

    expect(outcome).toMatchObject({ indicators: tagged, taggedCount: 2, search: '' });
  });

  it.each([
    ['one word, in any case', '?tab=indicators&q=ASTHMA', [tagged[0]]],
    ['every word, in any order', '?q=matter%20air', [tagged[1]]],
    ['words no name holds', '?q=asthma%20matter', []],
    ['only spaces', '?q=%20%20', tagged],
  ])('narrows the indicators to a search of %s', async (_case, query, expected) => {
    const { outcome } = await run(loadAdminTopic, {
      context: createContext(
        createFakeApiClient({
          [`GET ${TOPIC}`]: overview,
          [`GET ${TOPIC}/indicators`]: { indicators: tagged },
        }),
      ),
      params: { id: topic.id },
      query,
    });

    expect(outcome.indicators).toEqual(expected);
    expect(outcome.taggedCount).toBe(2);
  });

  // `:id` matches anything, so this is reachable by typing a URL. It is a page that does not
  // exist — not the bad gateway that letting the API reject the id would produce.
  it.each([
    ['a non-uuid segment', { id: 'not-a-uuid' }],
    ['no segment at all', {}],
  ])('answers %s with a 404 rather than calling the API', async (_case, params) => {
    await expect(
      run(loadAdminTopic, { context: createContext(createFakeApiClient()), params }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('loadAdminTopicToEdit', () => {
  it('fetches the topic by id for the rename form', async () => {
    const { outcome } = await run(loadAdminTopicToEdit, {
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: overview })),
      params: { id: topic.id },
    });

    expect(outcome.topic).toEqual(detail);
  });

  it('answers a malformed id with a 404 rather than calling the API', async () => {
    await expect(
      run(loadAdminTopicToEdit, {
        context: createContext(createFakeApiClient()),
        params: { id: 'not-a-uuid' },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('saveTopic', () => {
  function save(context: RouterContextProvider, body: Record<string, string>) {
    return run(saveTopic, {
      context,
      method: 'POST',
      body: { version: SHOWN_VERSION, ...body },
      params: { id: topic.id },
    });
  }

  it('does not call the API when the submission is invalid', async () => {
    const { outcome } = await save(createContext(createFakeApiClient()), { ...valid, title: '' });

    expect(outcome).toEqual({
      values: { ...valid, title: '' },
      fieldErrors: { title: 'Enter the name of the topic' },
      version: SHOWN_VERSION,
    });
  });

  it('puts the trimmed values to the topic id', async () => {
    const api = createFakeApiClient({ [`PUT ${TOPIC}`]: { changed: true, topic } });

    await save(createContext(api), { ...valid, title: '  Air quality  ' });

    expect(api.calls[0]?.body).toEqual({ ...valid, version: SHOWN_VERSION });
  });

  // Redirecting rather than rendering is what stops a refresh re-submitting, and the overview is
  // addressed by id, which a rename, though it changes the slug, leaves alone.
  it.each([true, false])(
    "redirects to the topic's overview when changed is %s",
    async (changed) => {
      const api = createFakeApiClient({ [`PUT ${TOPIC}`]: { changed, topic } });

      const { response } = await save(createContext(api), valid);

      expect(response.status).toBe(302);
      expect(response.headers.get('Location')).toBe(topicOverviewPath(topic.id));
      expect(response.headers.get('Set-Cookie')).toContain('fphd-internal-flash=');
    },
  );

  it.each([
    [
      'a rejected submission',
      400,
      { error: 'validation_failed', fieldErrors: { title: 'Enter the name of the topic' } },
      { title: 'Enter the name of the topic' },
    ],
    [
      'a name another topic has used',
      409,
      {
        error: 'slug_taken',
        fieldErrors: { title: 'Enter a different name, another topic has used this one' },
      },
      { title: 'Enter a different name, another topic has used this one' },
    ],
  ])('renders %s against its field', async (_case, status, error, fieldErrors) => {
    const api = createFakeApiClient({ [`PUT ${TOPIC}`]: refused(status, error) });

    const { outcome } = await save(createContext(api), valid);

    expect(outcome).toEqual({ values: valid, fieldErrors, version: SHOWN_VERSION });
  });

  it('reports a refusal that names no field as the form not saved', async () => {
    const api = createFakeApiClient({ [`PUT ${TOPIC}`]: refused(400, { error: 'invalid_id' }) });

    const { outcome } = await save(createContext(api), valid);

    expect(outcome).toEqual({
      values: valid,
      fieldErrors: {},
      formError: FORM_NOT_SAVED,
      version: SHOWN_VERSION,
    });
  });

  it('keeps the submitted values when the topic changed since, to save against its version now', async () => {
    const version = 'b'.repeat(64);
    const api = createFakeApiClient({
      [`PUT ${TOPIC}`]: refused(409, { error: 'changed', version }),
    });

    const { outcome } = await save(createContext(api), valid);

    expect(outcome).toEqual({ values: valid, fieldErrors: {}, formError: TOPIC_CHANGED, version });
  });

  it('keeps the submitted values when the API rejects them', async () => {
    const api = createFakeApiClient({
      [`PUT ${TOPIC}`]: refused(409, {
        error: 'slug_taken',
        fieldErrors: { title: 'Enter a different name, another topic has used this one' },
      }),
    });

    const { outcome } = await save(createContext(api), {
      ...valid,
      title: 'Taken name',
    });

    expect(outcome).toMatchObject({ values: { ...valid, title: 'Taken name' } });
  });
});

describe('createTopic', () => {
  function create(context: RouterContextProvider, body: Record<string, string>) {
    return run(createTopic, { context, method: 'POST', body });
  }

  it('does not call the API when the submission is invalid', async () => {
    const { outcome } = await create(createContext(createFakeApiClient()), { ...valid, title: '' });

    expect(outcome).toEqual({
      values: { ...valid, title: '' },
      fieldErrors: { title: 'Enter the name of the topic' },
    });
  });

  it("posts the trimmed name, then redirects to the new topic's overview with a flash", async () => {
    const api = createFakeApiClient({ [`POST ${TOPICS}`]: { topic } });

    const { response } = await create(createContext(api), {
      ...valid,
      title: '  Air quality  ',
    });

    expect(api.calls[0]?.body).toEqual(valid);
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(topicOverviewPath(topic.id));
    expect(response.headers.get('Set-Cookie')).toContain('fphd-internal-flash=');
  });

  it('keeps the submitted values against the name when another topic has used it', async () => {
    const api = createFakeApiClient({
      [`POST ${TOPICS}`]: refused(409, {
        error: 'slug_taken',
        fieldErrors: { title: 'Enter a different name, another topic has used this one' },
      }),
    });

    const { outcome } = await create(createContext(api), {
      ...valid,
      title: 'Taken name',
    });

    expect(outcome).toEqual({
      values: { ...valid, title: 'Taken name' },
      fieldErrors: { title: 'Enter a different name, another topic has used this one' },
    });
  });

  it('reports a refusal that names no field as the form not saved', async () => {
    const api = createFakeApiClient({
      [`POST ${TOPICS}`]: refused(400, { error: 'validation_failed', fieldErrors: {} }),
    });

    const { outcome } = await create(createContext(api), valid);

    expect(outcome).toEqual({ values: valid, fieldErrors: {}, formError: FORM_NOT_SAVED });
  });
});

describe('the message a create leaves for the page it redirects to', () => {
  it("tells the new topic's overview that the topic was created", async () => {
    const { response } = await run(createTopic, {
      context: createContext(createFakeApiClient({ [`POST ${TOPICS}`]: { topic } })),
      method: 'POST',
      body: valid,
    });

    const { outcome } = await run(loadAdminTopic, {
      context: createContext(
        createFakeApiClient({
          [`GET ${TOPIC}`]: overview,
          [`GET ${TOPIC}/indicators`]: noIndicators,
        }),
      ),
      cookie: cookieFrom(response),
      params: { id: topic.id },
    });

    expect(outcome.notification).toBe('Topic created');
  });
});

describe('the message a save leaves for the page it redirects to', () => {
  async function messageAfter(changed: boolean): Promise<string | undefined> {
    const { response } = await run(saveTopic, {
      context: createContext(createFakeApiClient({ [`PUT ${TOPIC}`]: { changed, topic } })),
      method: 'POST',
      body: valid,
      params: { id: topic.id },
    });

    const { outcome } = await run(loadAdminTopic, {
      context: createContext(
        createFakeApiClient({
          [`GET ${TOPIC}`]: overview,
          [`GET ${TOPIC}/indicators`]: noIndicators,
        }),
      ),
      cookie: cookieFrom(response),
      params: { id: topic.id },
    });

    return outcome.notification;
  }

  it('says the topic was renamed when the name changed', async () => {
    expect(await messageAfter(true)).toBe('Topic renamed');
  });

  it('says nothing changed when the submission matched what was stored', async () => {
    expect(await messageAfter(false)).toBe('No changes were made');
  });
});

const SUBTOPICS = `${TOPIC}/subtopics` as const;
const SUBTOPIC = `${SUBTOPICS}/${subtopic.id}` as const;
const subtopicParams = { id: topic.id, subtopicId: subtopic.id };

const STATUS = `${TOPIC}/status` as const;

describe('publishTopic', () => {
  it('makes the topic live, then shows its overview again with a flash', async () => {
    const api = createFakeApiClient({ [`PUT ${STATUS}`]: { changed: true, topic } });

    const { response } = await run(publishTopic, {
      context: createContext(api),
      method: 'POST',
      params: { id: topic.id },
    });

    expect(api.calls).toMatchObject([{ method: 'PUT', path: STATUS, body: { change: 'publish' } }]);
    expect(response.headers.get('Location')).toBe(topicOverviewPath(topic.id));
    expect(response.headers.get('Set-Cookie')).toContain('fphd-internal-flash=');
  });

  it('answers a malformed id with a 404 rather than calling the API', async () => {
    await expect(
      run(publishTopic, {
        context: createContext(createFakeApiClient()),
        method: 'POST',
        params: { id: 'not-a-uuid' },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('loadTopicStatusChange', () => {
  it.each([
    ['retire', 'live'],
    ['unretire', 'retired'],
  ] as const)('names the topic to %s while it is %s', async (change, status) => {
    const { outcome } = await run(loadTopicStatusChange(change), {
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: { ...detail, status } })),
      params: { id: topic.id },
    });

    expect(outcome).toEqual({ topic: { id: topic.id, title: topic.title } });
  });

  it.each([
    ['retire', 'retired'],
    ['retire', 'draft'],
    ['unretire', 'live'],
  ] as const)('sends a page to %s a %s topic back to its overview', async (change, status) => {
    const thrown = await run(loadTopicStatusChange(change), {
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: { ...detail, status } })),
      params: { id: topic.id },
    }).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get('Location')).toBe(topicOverviewPath(topic.id));
  });
});

describe('changeTopicStatus', () => {
  function answer(change: 'retire' | 'unretire', api: FakeApiClient, body: Record<string, string>) {
    return run(changeTopicStatus(change), {
      context: createContext(api),
      method: 'POST',
      body,
      params: { id: topic.id },
    });
  }

  it.each(['retire', 'unretire'] as const)(
    'on Yes, asks the API to %s the topic and returns to its overview',
    async (change) => {
      const api = createFakeApiClient({ [`PUT ${STATUS}`]: { changed: true, topic } });

      const { response } = await answer(change, api, { confirm: 'yes' });

      expect(api.calls).toMatchObject([{ method: 'PUT', path: STATUS, body: { change } }]);
      expect(response.headers.get('Location')).toBe(topicOverviewPath(topic.id));
      expect(response.headers.get('Set-Cookie')).toContain('fphd-internal-flash=');
    },
  );

  it('returns to the overview on No without calling the API or leaving a flash', async () => {
    const api = createFakeApiClient();

    const { response } = await answer('retire', api, { confirm: 'no' });

    expect(api.calls).toEqual([]);
    expect(response.headers.get('Location')).toBe(topicOverviewPath(topic.id));
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('returns to the overview when the status no longer allows the change', async () => {
    const api = createFakeApiClient({
      [`PUT ${STATUS}`]: refused(409, { error: 'not_allowed' }),
    });

    const { response } = await answer('retire', api, { confirm: 'yes' });

    expect(response.headers.get('Location')).toBe(topicOverviewPath(topic.id));
  });

  it.each(['retire', 'unretire'] as const)(
    'asks again when neither answer was chosen on the %s page',
    async (change) => {
      const { outcome } = await answer(change, createFakeApiClient(), {});

      expect(outcome).toEqual({ fieldErrors: { confirm: statusChangeUnanswered(change) } });
    },
  );
});

describe('the message a status change leaves for the overview', () => {
  async function messageAfter(response: Response): Promise<string | undefined> {
    const { outcome } = await run(loadAdminTopic, {
      context: createContext(
        createFakeApiClient({
          [`GET ${TOPIC}`]: overview,
          [`GET ${TOPIC}/indicators`]: noIndicators,
        }),
      ),
      cookie: cookieFrom(response),
      params: { id: topic.id },
    });
    return outcome.notification;
  }

  it.each([
    ['published', publishTopic, true, 'Topic published'],
    ['retired', changeTopicStatus('retire'), true, 'Topic retired'],
    ['unretired', changeTopicStatus('unretire'), true, 'Topic unretired'],
    ['left as it was', publishTopic, false, 'No changes were made'],
  ] as const)('says the topic was %s', async (_case, handler, changed, message) => {
    const { response } = await run(handler as (args: never) => Promise<unknown>, {
      context: createContext(createFakeApiClient({ [`PUT ${STATUS}`]: { changed, topic } })),
      method: 'POST',
      body: { confirm: 'yes' },
      params: { id: topic.id },
    });

    expect(await messageAfter(response)).toBe(message);
  });

  it.each([
    ['publish', publishTopic],
    ['retire', changeTopicStatus('retire')],
    ['unretire', changeTopicStatus('unretire')],
  ] as const)(
    'says nothing changed when the topic has moved before a %s',
    async (_case, handler) => {
      const { response } = await run(handler as (args: never) => Promise<unknown>, {
        context: createContext(
          createFakeApiClient({ [`PUT ${STATUS}`]: refused(409, { error: 'not_allowed' }) }),
        ),
        method: 'POST',
        body: { confirm: 'yes' },
        params: { id: topic.id },
      });

      expect(await messageAfter(response)).toBe(
        "No changes were made because the topic's status has changed",
      );
    },
  );
});

describe('loadAdminSubtopic', () => {
  it("finds the sub-topic in its topic's overview", async () => {
    const { outcome } = await run(loadAdminSubtopic, {
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: withSubtopic })),
      params: subtopicParams,
    });

    expect(outcome).toEqual({ topic: { id: topic.id, title: topic.title }, subtopic });
  });

  it('answers a sub-topic the topic does not have with a 404', async () => {
    await expect(
      run(loadAdminSubtopic, {
        context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: overview })),
        params: subtopicParams,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('answers a malformed sub-topic id with a 404 rather than calling the API', async () => {
    await expect(
      run(loadAdminSubtopic, {
        context: createContext(createFakeApiClient()),
        params: { id: topic.id, subtopicId: 'not-a-uuid' },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('createSubtopic', () => {
  function add(api: FakeApiClient, body: Record<string, string>) {
    return run(createSubtopic, {
      context: createContext(api),
      method: 'POST',
      body,
      params: { id: topic.id },
    });
  }

  it('posts the trimmed name to the topic, then returns to its Sub-topics tab', async () => {
    const api = createFakeApiClient({ [`POST ${SUBTOPICS}`]: { subtopic } });

    const { response } = await add(api, { title: '  Pollen  ' });

    expect(api.calls[0]?.body).toEqual({ title: 'Pollen' });
    expect(response.headers.get('Location')).toBe(subtopicsTabPath(topic.id));
  });

  it('does not call the API for an empty name', async () => {
    const { outcome } = await add(createFakeApiClient(), { title: ' ' });

    expect(outcome).toEqual({
      values: { title: ' ' },
      fieldErrors: { title: 'Enter the name of the sub-topic' },
    });
  });

  it('keeps what was typed against the name when the topic has a sub-topic called that', async () => {
    const message = 'Enter a different name, this topic has a sub-topic called that';
    const api = createFakeApiClient({
      [`POST ${SUBTOPICS}`]: refused(409, { error: 'slug_taken', fieldErrors: { title: message } }),
    });

    const { outcome } = await add(api, { title: 'Pollen' });

    expect(outcome).toMatchObject({ values: { title: 'Pollen' }, fieldErrors: { title: message } });
  });
});

describe('saveSubtopic', () => {
  function save(api: FakeApiClient, body: Record<string, string>) {
    return run(saveSubtopic, {
      context: createContext(api),
      method: 'POST',
      body: { version: SHOWN_VERSION, ...body },
      params: subtopicParams,
    });
  }

  it('puts the trimmed name with the version the page was shown', async () => {
    const api = createFakeApiClient({ [`PUT ${SUBTOPIC}`]: { changed: true, subtopic } });

    const { response } = await save(api, { title: ' Pollen count ' });

    expect(api.calls[0]?.body).toEqual({ title: 'Pollen count', version: SHOWN_VERSION });
    expect(response.headers.get('Location')).toBe(subtopicsTabPath(topic.id));
  });

  it('keeps what was typed when the sub-topic changed since, to save against its version now', async () => {
    const version = 'b'.repeat(64);
    const api = createFakeApiClient({
      [`PUT ${SUBTOPIC}`]: refused(409, { error: 'changed', version }),
    });

    const { outcome } = await save(api, { title: 'Pollen count' });

    expect(outcome).toEqual({
      values: { title: 'Pollen count' },
      fieldErrors: {},
      formError: SUBTOPIC_CHANGED,
      version,
    });
  });
});

describe('removeSubtopic', () => {
  function answer(api: FakeApiClient, body: Record<string, string>) {
    return run(removeSubtopic, {
      context: createContext(api),
      method: 'POST',
      body,
      params: subtopicParams,
    });
  }

  it('removes the sub-topic on Yes, then returns to the Sub-topics tab with a flash', async () => {
    const api = createFakeApiClient({ [`DELETE ${SUBTOPIC}`]: noContent });

    const { response } = await answer(api, { remove: 'yes' });

    expect(api.calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
      `DELETE ${SUBTOPIC}`,
    ]);
    expect(response.headers.get('Location')).toBe(subtopicsTabPath(topic.id));
    expect(response.headers.get('Set-Cookie')).toContain('fphd-internal-flash=');
  });

  it('returns to the Sub-topics tab on No without calling the API or leaving a flash', async () => {
    const api = createFakeApiClient();

    const { response } = await answer(api, { remove: 'no' });

    expect(api.calls).toEqual([]);
    expect(response.headers.get('Location')).toBe(subtopicsTabPath(topic.id));
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('returns to the Sub-topics tab when the sub-topic has already gone', async () => {
    const api = createFakeApiClient({
      [`DELETE ${SUBTOPIC}`]: fails(new Response('Not Found', { status: 404 })),
    });

    const { response } = await answer(api, { remove: 'yes' });

    expect(response.headers.get('Location')).toBe(subtopicsTabPath(topic.id));
  });

  it('asks again when neither answer was chosen', async () => {
    const { outcome } = await answer(createFakeApiClient(), {});

    expect(outcome).toEqual({ fieldErrors: { remove: REMOVE_SUBTOPIC_UNANSWERED } });
  });
});

describe('the message a sub-topic change leaves for the Sub-topics tab', () => {
  async function messageAfter(response: Response): Promise<string | undefined> {
    const { outcome } = await run(loadAdminTopic, {
      context: createContext(
        createFakeApiClient({
          [`GET ${TOPIC}`]: withSubtopic,
          [`GET ${TOPIC}/indicators`]: noIndicators,
        }),
      ),
      cookie: cookieFrom(response),
      params: { id: topic.id },
    });
    return outcome.notification;
  }

  it.each([
    ['added', createSubtopic, `POST ${SUBTOPICS}`, { subtopic }, 'Sub-topic added'],
    ['renamed', saveSubtopic, `PUT ${SUBTOPIC}`, { changed: true, subtopic }, 'Sub-topic renamed'],
    [
      'left as it was',
      saveSubtopic,
      `PUT ${SUBTOPIC}`,
      { changed: false, subtopic },
      'No changes were made',
    ],
    ['removed', removeSubtopic, `DELETE ${SUBTOPIC}`, noContent, 'Sub-topic removed'],
  ] as const)('says the sub-topic was %s', async (_case, handler, call, answered, message) => {
    const { response } = await run(handler as (args: never) => Promise<unknown>, {
      context: createContext(createFakeApiClient({ [call]: answered })),
      method: 'POST',
      body: { title: 'Pollen', version: SHOWN_VERSION, remove: 'yes' },
      params: subtopicParams,
    });

    expect(await messageAfter(response)).toBe(message);
  });
});
