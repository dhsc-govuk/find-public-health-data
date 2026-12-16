import { request } from '@fphd/express/testing';
import type { Logger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import type { Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { editVersion } from './edit-version.ts';
import type { SubtopicRow } from './subtopic-repository.ts';
import {
  createFakeInternalRepositories,
  createRouterTestApp,
  type FakeInternalRepositoryOverrides,
  handlerLogLines,
  TEST_USER_ID,
  testActor,
  testAuthenticator,
  testAuthorization,
} from './testing.ts';
import type { TopicWithEditor } from './topic-repository.ts';
import { internalTopicsRouter } from './topics.ts';

const topic: TopicWithEditor = {
  id: '00000000-0000-7000-8000-000000000001',
  slug: 'topic-a',
  title: 'Topic A',
  description: '',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  publishedAt: new Date('2026-01-01T00:00:00.000Z'),
  retiredAt: null,
  createdBy: TEST_USER_ID,
  updatedBy: TEST_USER_ID,
  lastEditedBy: 'Alex Morgan',
};

const validSubmission = { title: 'Topic A' };

const noContent = {
  'overview-summary': '',
  'official-statistics': '',
  reports: '',
  'regional-and-local': '',
  'other-information': '',
};

const topicVersion = editVersion({ title: validSubmission.title, slug: 'topic-a' });

// The router on the API app, which gives each request its logger and request id.
function createTestApp(
  overrides: FakeInternalRepositoryOverrides['topics'] = {},
  logger?: Logger,
): Express {
  const repositories = createFakeInternalRepositories({ topics: overrides });

  return createRouterTestApp(internalTopicsRouter(repositories.topics, testAuthenticator), logger);
}

function adminAuthorization(roles: readonly string[] = ['data-publisher', 'core-admin']) {
  return testAuthorization(roles);
}

describe('the internal topics surface', () => {
  const paths = [
    ['get', '/api/internal/topics'],
    ['post', '/api/internal/topics'],
    ['get', `/api/internal/topics/${topic.id}`],
    ['put', `/api/internal/topics/${topic.id}`],
    ['put', `/api/internal/topics/${topic.id}/status`],
  ] as const;

  it.each(paths)('rejects an anonymous %s %s', async (method, path) => {
    const response = await request(createTestApp())[method](path);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it.each(paths)('rejects a signed-in non-admin %s %s', async (method, path) => {
    const response = await request(createTestApp())
      [method](path)
      .set('Authorization', await adminAuthorization(['data-publisher']));

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });
});

describe('GET /api/internal/topics', () => {
  it('lists topics with their ids and last editors, as ISO timestamps', async () => {
    const response = await request(createTestApp({ list: async () => [topic] }))
      .get('/api/internal/topics')
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      {
        id: topic.id,
        slug: 'topic-a',
        title: 'Topic A',
        status: 'live',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        lastEditedBy: 'Alex Morgan',
      },
    ]);
  });
});

describe('POST /api/internal/topics', () => {
  async function post(app: Express, body: unknown) {
    return request(app)
      .post('/api/internal/topics')
      .set('Authorization', await adminAuthorization())
      .send(body as object);
  }

  it('creates the topic and returns it with the id the database minted', async () => {
    const app = createTestApp({ create: async () => ({ ok: true, topic }) });

    const response = await post(app, validSubmission);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      topic: {
        id: topic.id,
        slug: 'topic-a',
        title: 'Topic A',
        status: 'live',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        version: topicVersion,
      },
    });
  });

  it('logs the creation under the request id, by the topic id alone', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp({ create: async () => ({ ok: true, topic }) }, logger);

    const response = await post(app, validSubmission);

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Topic created',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        topicId: topic.id,
        user: expect.objectContaining({ id: TEST_USER_ID }),
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('Topic A');
  });

  it('trims the submitted values before creating', async () => {
    let written: unknown;
    const app = createTestApp({
      create: async (values) => {
        written = values;
        return { ok: true, topic };
      },
    });

    await post(app, { title: '  Topic A  ' });

    expect(written).toEqual({ title: 'Topic A', slug: 'topic-a' });
  });

  it('takes the slug from the name and ignores any slug sent', async () => {
    let written: unknown;
    const app = createTestApp({
      create: async (values) => {
        written = values;
        return { ok: true, topic };
      },
    });

    await post(app, { title: 'Sexual & reproductive health', slug: 'chosen' });

    expect(written).toMatchObject({ slug: 'sexual-reproductive-health' });
  });

  it('creates the topic as the signed-in user', async () => {
    let writer: unknown;
    const app = createTestApp({
      create: async (_values, actor) => {
        writer = actor;
        return { ok: true, topic };
      },
    });

    const response = await post(app, validSubmission);

    expect(writer).toEqual(testActor(response));
  });

  it('rejects an invalid submission with a field message', async () => {
    const response = await post(createTestApp(), { ...validSubmission, title: '   ' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { title: 'Enter the name of the topic' },
    });
  });

  it('returns a 409 with a message on the name when another topic has used its slug', async () => {
    const app = createTestApp({ create: async () => ({ ok: false, reason: 'slug_taken' }) });

    const response = await post(app, validSubmission);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: 'slug_taken',
      fieldErrors: { title: 'Enter a different name, another topic has used this one' },
    });
  });

  it('does not reach the repository when the submission is invalid', async () => {
    // Nothing is stubbed, so any repository call throws and the response would be a 500.
    const response = await post(createTestApp(), { title: '' });

    expect(response.status).toBe(400);
  });
});

describe('GET /api/internal/topics/:id', () => {
  it('returns the topic with its status, last editor and sub-topics', async () => {
    const app = createTestApp({
      findById: async () => topic,
      listSubtopics: async () => [],
      findContent: async () => noContent,
    });

    const response = await request(app)
      .get(`/api/internal/topics/${topic.id}`)
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: topic.id,
      status: 'live',
      lastEditedBy: 'Alex Morgan',
      subtopics: [],
    });
  });

  it('returns each field of the page content in order, with the version its edit sends back', async () => {
    const app = createTestApp({
      findById: async () => topic,
      listSubtopics: async () => [],
      findContent: async () => ({ ...noContent, reports: '- [A report](https://example.com)' }),
    });

    const response = await request(app)
      .get(`/api/internal/topics/${topic.id}`)
      .set('Authorization', await adminAuthorization());

    expect(response.body.pageContent).toEqual([
      { field: 'overview-summary', text: '', version: editVersion({ content: '' }) },
      { field: 'official-statistics', text: '', version: editVersion({ content: '' }) },
      {
        field: 'reports',
        text: '- [A report](https://example.com)',
        version: editVersion({ content: '- [A report](https://example.com)' }),
      },
      { field: 'regional-and-local', text: '', version: editVersion({ content: '' }) },
      { field: 'other-information', text: '', version: editVersion({ content: '' }) },
    ]);
  });

  it('returns the standard not-found body for an unknown id', async () => {
    const app = createTestApp({
      findById: async () => undefined,
      listSubtopics: async () => [],
      findContent: async () => undefined,
    });
    const response = await request(app)
      .get('/api/internal/topics/00000000-0000-7000-8000-0000000000ff')
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('refuses a malformed id rather than handing it to the database', async () => {
    const response = await request(createTestApp())
      .get('/api/internal/topics/not-a-uuid')
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });
});

describe('PUT /api/internal/topics/:id', () => {
  async function put(app: Express, body: object, id: string = topic.id) {
    return request(app)
      .put(`/api/internal/topics/${id}`)
      .set('Authorization', await adminAuthorization())
      .send({ version: topicVersion, ...body });
  }

  it('reports a write that changed the topic', async () => {
    const app = createTestApp({
      update: async () => ({ ok: true, topic, changed: true }),
    });

    const response = await put(app, validSubmission);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      changed: true,
      topic: {
        id: topic.id,
        slug: 'topic-a',
        title: 'Topic A',
        status: 'live',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        version: topicVersion,
      },
    });
  });

  it('logs the update under the request id, with whether it changed anything', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp({ update: async () => ({ ok: true, topic, changed: true }) }, logger);

    const response = await put(app, validSubmission);

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Topic updated',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        topicId: topic.id,
        changed: true,
        user: expect.objectContaining({ id: TEST_USER_ID }),
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('Topic A');
  });

  it('saves only the topic the form was shown, taking its version from the fields it edits', async () => {
    const update = vi.fn().mockResolvedValue({ ok: true, topic, changed: true });

    await put(createTestApp({ update }), validSubmission);

    const precondition = update.mock.lastCall?.[3];
    expect(precondition.version).toBe(topicVersion);
    expect(precondition.versionOf(topic)).toBe(topicVersion);
    expect(precondition.versionOf({ ...topic, updatedAt: new Date() })).toBe(topicVersion);
    expect(precondition.versionOf({ ...topic, title: 'Renamed since' })).not.toBe(topicVersion);
  });

  it('answers changed, with the version now, for a topic changed since the form showed it', async () => {
    const version = editVersion({ ...validSubmission, title: 'Renamed since' });
    const app = createTestApp({ update: async () => ({ ok: false, reason: 'changed', version }) });

    const response = await put(app, validSubmission);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'changed', version });
  });

  it.each([
    ['no version', { version: undefined }],
    ['a version the API did not make', { version: 'stale' }],
  ])('refuses a save with %s without reaching the repository', async (_case, version) => {
    // Nothing is stubbed, so any repository call throws and the response would be a 500.
    const response = await put(createTestApp(), { ...validSubmission, ...version });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_version' });
  });

  it('reports a submission that changed nothing', async () => {
    const app = createTestApp({ update: async () => ({ ok: true, topic, changed: false }) });

    const response = await put(app, validSubmission);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ changed: false });
  });

  it('trims the submitted values before writing them', async () => {
    let written: unknown;
    const app = createTestApp({
      update: async (_id, values) => {
        written = values;
        return { ok: true, topic, changed: true };
      },
    });

    await put(app, { title: '  Topic A  ' });

    expect(written).toEqual({ title: 'Topic A', slug: 'topic-a' });
  });

  it('updates the topic as the signed-in user', async () => {
    let writer: unknown;
    const app = createTestApp({
      update: async (_id, _values, actor) => {
        writer = actor;
        return { ok: true, topic, changed: true };
      },
    });

    const response = await put(app, validSubmission);

    expect(writer).toEqual(testActor(response));
  });

  it('rejects an invalid submission with a field message', async () => {
    const response = await put(createTestApp(), { ...validSubmission, title: '   ' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { title: 'Enter the name of the topic' },
    });
  });

  it('refuses a malformed id', async () => {
    const response = await put(createTestApp(), validSubmission, 'not-a-uuid');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it('returns a 404 when the topic has gone', async () => {
    const app = createTestApp({ update: async () => ({ ok: false, reason: 'not_found' }) });

    const response = await put(app, validSubmission);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('returns a 409 with a message on the name when another topic has used its slug', async () => {
    const app = createTestApp({ update: async () => ({ ok: false, reason: 'slug_taken' }) });

    const response = await put(app, validSubmission);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: 'slug_taken',
      fieldErrors: { title: 'Enter a different name, another topic has used this one' },
    });
  });

  it('does not reach the repository when the submission is invalid', async () => {
    // Nothing is stubbed, so any repository call throws and the response would be a 500.
    const response = await put(createTestApp(), { title: '' });

    expect(response.status).toBe(400);
  });
});

describe('PUT /api/internal/topics/:id/status', () => {
  async function put(app: Express, body: object, id: string = topic.id) {
    return request(app)
      .put(`/api/internal/topics/${id}/status`)
      .set('Authorization', await adminAuthorization())
      .send(body);
  }

  it('makes the move asked for, as the signed-in user', async () => {
    let asked: unknown;
    const retired = { ...topic, retiredAt: new Date('2026-02-01T00:00:00.000Z') };
    const app = createTestApp({
      changeStatus: async (id, change, actor) => {
        asked = { id, change, actor };
        return { ok: true, topic: retired, changed: true };
      },
    });

    const response = await put(app, { change: 'retire' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ changed: true, topic: { status: 'retired' } });
    expect(asked).toEqual({ id: topic.id, change: 'retire', actor: testActor(response) });
  });

  it('logs the change under the request id', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp(
      { changeStatus: async () => ({ ok: true, topic, changed: true }) },
      logger,
    );

    await put(app, { change: 'publish' });

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        msg: 'Topic status changed',
        topicId: topic.id,
        change: 'publish',
        changed: true,
      }),
    ]);
  });

  it.each([
    ['a status in place of a move', { status: 'live' }],
    ['a move that does not exist', { change: 'delete' }],
    ['no move', {}],
  ])('refuses %s without reaching the repository', async (_case, body) => {
    const response = await put(createTestApp(), body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'validation_failed' });
  });

  it('refuses a malformed id', async () => {
    const response = await put(createTestApp(), { change: 'publish' }, 'not-a-uuid');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it.each([
    ['not_found', 404, { error: 'not_found' }],
    ['not_allowed', 409, { error: 'not_allowed' }],
  ] as const)('answers %s with %i', async (reason, status, body) => {
    const app = createTestApp({ changeStatus: async () => ({ ok: false, reason }) });

    const response = await put(app, { change: 'retire' });

    expect(response.status).toBe(status);
    expect(response.body).toEqual(body);
  });
});

const subtopic: SubtopicRow = {
  id: '00000000-0000-7000-8000-000000000002',
  topicId: topic.id,
  slug: 'heart-failure',
  title: 'Heart failure',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
};

const subtopicVersion = editVersion({ title: 'Heart failure', slug: 'heart-failure' });

const SUBTOPICS = `/api/internal/topics/${topic.id}/subtopics`;
const SUBTOPIC = `${SUBTOPICS}/${subtopic.id}`;

describe("the topic's sub-topics", () => {
  it('lists them on the topic, each with the version its rename sends back', async () => {
    const app = createTestApp({
      findById: async () => topic,
      listSubtopics: async () => [subtopic],
      findContent: async () => noContent,
    });

    const response = await request(app)
      .get(`/api/internal/topics/${topic.id}`)
      .set('Authorization', await adminAuthorization());

    expect(response.body.subtopics).toEqual([
      { id: subtopic.id, slug: 'heart-failure', title: 'Heart failure', version: subtopicVersion },
    ]);
  });

  it.each([
    ['post', SUBTOPICS],
    ['put', SUBTOPIC],
    ['delete', SUBTOPIC],
  ] as const)('refuses %s from someone who cannot manage topics', async (method, path) => {
    const response = await request(createTestApp())
      [method](path)
      .set('Authorization', await testAuthorization(['data-publisher']));

    expect(response.status).toBe(403);
  });
});

describe('POST /api/internal/topics/:id/subtopics', () => {
  async function post(app: Express, body: unknown, path = SUBTOPICS) {
    return request(app)
      .post(path)
      .set('Authorization', await adminAuthorization())
      .send(body as object);
  }

  it('adds the trimmed name with the slug it gives, as the signed-in user', async () => {
    let written: unknown;
    let writer: unknown;
    const app = createTestApp({
      createSubtopic: async (topicId, values, actor) => {
        written = { topicId, ...values };
        writer = actor;
        return { ok: true, subtopic };
      },
    });

    const response = await post(app, { title: '  Heart failure  ', slug: 'ignored' });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      subtopic: {
        id: subtopic.id,
        slug: 'heart-failure',
        title: 'Heart failure',
        version: subtopicVersion,
      },
    });
    expect(written).toEqual({ topicId: topic.id, title: 'Heart failure', slug: 'heart-failure' });
    expect(writer).toEqual(testActor(response));
  });

  it('refuses an empty name without reaching the repository', async () => {
    const response = await post(createTestApp(), { title: ' ' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { title: 'Enter the name of the sub-topic' },
    });
  });

  it('answers a 409 on the name when the topic has a sub-topic called that', async () => {
    const app = createTestApp({
      createSubtopic: async () => ({ ok: false, reason: 'slug_taken' }),
    });

    const response = await post(app, { title: 'Heart failure' });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: 'slug_taken',
      fieldErrors: { title: 'Enter a different name, this topic has a sub-topic called that' },
    });
  });

  it('answers a 404 for a topic that does not exist, and a 400 for a malformed id', async () => {
    const app = createTestApp({ createSubtopic: async () => ({ ok: false, reason: 'not_found' }) });

    expect((await post(app, { title: 'Orphan' })).status).toBe(404);
    expect(
      (await post(app, { title: 'Orphan' }, '/api/internal/topics/not-a-uuid/subtopics')).status,
    ).toBe(400);
  });
});

describe('PUT /api/internal/topics/:id/subtopics/:subtopicId', () => {
  async function put(app: Express, body: object, path = SUBTOPIC) {
    return request(app)
      .put(path)
      .set('Authorization', await adminAuthorization())
      .send({ version: subtopicVersion, ...body });
  }

  it('renames the sub-topic against the version it was shown', async () => {
    let asked: unknown;
    const app = createTestApp({
      updateSubtopic: async (topicId, subtopicId, values, _actor, precondition) => {
        asked = { topicId, subtopicId, values, version: precondition.version };
        return { ok: true, subtopic: { ...subtopic, ...values }, changed: true };
      },
    });

    const response = await put(app, { title: 'Heart disease' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ changed: true, subtopic: { slug: 'heart-disease' } });
    expect(asked).toEqual({
      topicId: topic.id,
      subtopicId: subtopic.id,
      values: { title: 'Heart disease', slug: 'heart-disease' },
      version: subtopicVersion,
    });
  });

  it('answers a 409 with the current version when the sub-topic changed since', async () => {
    const version = 'b'.repeat(64);
    const app = createTestApp({
      updateSubtopic: async () => ({ ok: false, reason: 'changed', version }),
    });

    const response = await put(app, { title: 'Heart disease' });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'changed', version });
  });

  it('refuses a missing version or a malformed id', async () => {
    const app = createTestApp();

    expect(
      (
        await request(app)
          .put(SUBTOPIC)
          .set('Authorization', await adminAuthorization())
          .send({ title: 'No version' })
      ).body,
    ).toEqual({ error: 'invalid_version' });
    expect((await put(app, { title: 'Bad id' }, `${SUBTOPICS}/not-a-uuid`)).body).toEqual({
      error: 'invalid_id',
    });
  });

  it.each([
    ['not_found', 404, { error: 'not_found' }],
    [
      'slug_taken',
      409,
      {
        error: 'slug_taken',
        fieldErrors: { title: 'Enter a different name, this topic has a sub-topic called that' },
      },
    ],
  ] as const)('answers %s with %i', async (reason, status, body) => {
    const app = createTestApp({ updateSubtopic: async () => ({ ok: false, reason }) });

    const response = await put(app, { title: 'Heart disease' });

    expect(response.status).toBe(status);
    expect(response.body).toEqual(body);
  });
});

describe('DELETE /api/internal/topics/:id/subtopics/:subtopicId', () => {
  async function del(app: Express, path = SUBTOPIC) {
    return request(app)
      .delete(path)
      .set('Authorization', await adminAuthorization());
  }

  it('removes the sub-topic of that topic, as the signed-in user', async () => {
    let asked: unknown;
    const app = createTestApp({
      deleteSubtopic: async (topicId, subtopicId) => {
        asked = { topicId, subtopicId };
        return { ok: true };
      },
    });

    const response = await del(app);

    expect(response.status).toBe(204);
    expect(asked).toEqual({ topicId: topic.id, subtopicId: subtopic.id });
  });

  it('answers a 404 for a sub-topic the topic does not have', async () => {
    const app = createTestApp({ deleteSubtopic: async () => ({ ok: false, reason: 'not_found' }) });

    expect((await del(app)).status).toBe(404);
  });

  it('refuses a malformed sub-topic id', async () => {
    expect((await del(createTestApp(), `${SUBTOPICS}/not-a-uuid`)).status).toBe(400);
  });
});
