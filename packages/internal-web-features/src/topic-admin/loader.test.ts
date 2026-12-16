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

import { FORM_NOT_SAVED } from '../form-refusal.ts';
import { SHOWN_VERSION } from '../testing.ts';
import { REMOVE_SUBTOPIC_UNANSWERED } from './form.ts';
import {
  createSubtopic,
  createTopic,
  deleteTopic,
  loadAdminSubtopic,
  loadAdminTopic,
  loadAdminTopics,
  loadAdminTopicToDelete,
  loadAdminTopicToEdit,
  removeSubtopic,
  SUBTOPIC_CHANGED,
  saveSubtopic,
  saveTopic,
  TOPIC_CHANGED,
} from './loader.ts';
import {
  deleteTopicPath,
  subtopicsTabPath,
  TOPICS_ADMIN_PATH,
  topicOverviewPath,
} from './paths.ts';

const flashStorage = createFlashSessionStorage({
  audience: 'internal',
  secret: 'a-web-session-secret-that-is-long-enough-for-tests',
  secure: false,
});

const topic = {
  id: '00000000-0000-7000-8000-000000000001',
  slug: 'air-quality',
  title: 'Air quality',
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
  createdAt: topic.createdAt,
  updatedAt: topic.updatedAt,
  lastEditedBy: detail.lastEditedBy,
};

/** The topic as its overview and delete pages read it, with the count that decides a delete. */
const linkCounted = { ...detail, linkedIndicatorCount: 0 };

/** The topic as its overview reads it, with its sub-topics. */
const unlinked = { ...linkCounted, subtopics: [] };

const subtopic = {
  id: '00000000-0000-7000-8000-000000000002',
  slug: 'pollen',
  title: 'Pollen',
  version: SHOWN_VERSION,
};

/** The topic's overview with one sub-topic, which the sub-topic pages read. */
const withSubtopic = { ...unlinked, subtopics: [subtopic] };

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
}

/**
 * Loaders and the action are run through the flash middleware here because they are in the
 * app: the flash they read and write only exists inside it, and a message becomes a
 * `Set-Cookie` only because the middleware commits it onto the response.
 */
async function run<T>(
  handler: (args: never) => Promise<T>,
  { context, cookie, method = 'GET', body, params = {} }: RunOptions,
): Promise<{ outcome: T; response: Response }> {
  const request = new Request(`https://internal.test${topicOverviewPath(topic.id)}`, {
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
    const { response: written } = await run(deleteTopic, {
      context: createContext(createFakeApiClient({ [`DELETE ${TOPIC}`]: noContent })),
      method: 'POST',
      params: { id: topic.id },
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
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: unlinked })),
      params: { id: topic.id },
    });

    expect(outcome.topic).toEqual(unlinked);
    expect(outcome.notification).toBeUndefined();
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
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: unlinked })),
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

describe('loadAdminTopicToDelete', () => {
  it('fetches the topic by id so the page can name what will go', async () => {
    const { outcome } = await run(loadAdminTopicToDelete, {
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: unlinked })),
      params: { id: topic.id },
    });

    expect(outcome.topic).toEqual(linkCounted);
  });

  it('answers a malformed id with a 404 rather than calling the API', async () => {
    await expect(
      run(loadAdminTopicToDelete, {
        context: createContext(createFakeApiClient()),
        params: { id: 'not-a-uuid' },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('deleteTopic', () => {
  it('deletes by id, then redirects to the list with a flash', async () => {
    const { response } = await run(deleteTopic, {
      context: createContext(createFakeApiClient({ [`DELETE ${TOPIC}`]: noContent })),
      method: 'POST',
      params: { id: topic.id },
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(TOPICS_ADMIN_PATH);
    expect(response.headers.get('Set-Cookie')).toContain('fphd-internal-flash=');
  });

  it('sends a topic linked since the confirmation loaded back to that page, unflashed', async () => {
    const api = createFakeApiClient({ [`DELETE ${TOPIC}`]: refused(409, { error: 'in_use' }) });

    const { response } = await run(deleteTopic, {
      context: createContext(api),
      method: 'POST',
      params: { id: topic.id },
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(deleteTopicPath(topic.id));
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('answers a malformed id with a 404 rather than calling the API', async () => {
    await expect(
      run(deleteTopic, {
        context: createContext(createFakeApiClient()),
        method: 'POST',
        params: { id: 'not-a-uuid' },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('the message a create or delete leaves for the page it redirects to', () => {
  it("tells the new topic's overview that the topic was created", async () => {
    const { response } = await run(createTopic, {
      context: createContext(createFakeApiClient({ [`POST ${TOPICS}`]: { topic } })),
      method: 'POST',
      body: valid,
    });

    const { outcome } = await run(loadAdminTopic, {
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: unlinked })),
      cookie: cookieFrom(response),
      params: { id: topic.id },
    });

    expect(outcome.notification).toBe('Topic created');
  });

  it('tells the topic list that the topic was deleted', async () => {
    const { response } = await run(deleteTopic, {
      context: createContext(createFakeApiClient({ [`DELETE ${TOPIC}`]: noContent })),
      method: 'POST',
      params: { id: topic.id },
    });

    const { outcome } = await run(loadAdminTopics, {
      context: createContext(createFakeApiClient({ [`GET ${TOPICS}`]: [] })),
      cookie: cookieFrom(response),
    });

    expect(outcome.notification).toBe('Topic deleted');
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
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: unlinked })),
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
        context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: unlinked })),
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
      context: createContext(createFakeApiClient({ [`GET ${TOPIC}`]: withSubtopic })),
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
