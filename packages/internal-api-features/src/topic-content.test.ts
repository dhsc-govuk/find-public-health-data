import { request } from '@fphd/express/testing';
import type { Logger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import type { Express } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { editVersion } from './edit-version.ts';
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
import { internalTopicContentRouter, topicContentVersion } from './topic-content.ts';

const TOPIC_ID = '00000000-0000-7000-8000-000000000001';
const PATH = `/api/internal/topics/${TOPIC_ID}/content/overview-summary`;
const SHOWN_VERSION = topicContentVersion('Shown text');

function createTestApp(
  overrides: FakeInternalRepositoryOverrides['topics'] = {},
  logger?: Logger,
): Express {
  const repositories = createFakeInternalRepositories({ topics: overrides });

  return createRouterTestApp(
    internalTopicContentRouter(repositories.topics, testAuthenticator),
    logger,
  );
}

async function put(app: Express, body: object, path = PATH) {
  return request(app)
    .put(path)
    .set('Authorization', await testAuthorization(['data-publisher', 'core-admin']))
    .send({ version: SHOWN_VERSION, ...body });
}

describe('PUT /api/internal/topics/:id/content/:field', () => {
  it('rejects an anonymous request', async () => {
    const response = await request(createTestApp()).put(PATH).send({});

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
  });

  it('refuses someone who cannot manage topics', async () => {
    const response = await request(createTestApp())
      .put(PATH)
      .set('Authorization', await testAuthorization(['data-publisher']))
      .send({ version: SHOWN_VERSION, content: 'Text' });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it('saves the field, trimmed, as the signed-in user, against the version the form was shown', async () => {
    const updateContent = vi.fn().mockResolvedValue({ ok: true, changed: true });
    const app = createTestApp({ updateContent });

    const response = await put(
      app,
      { content: '  First line\r\n\r\n- a point  ' },
      `/api/internal/topics/${TOPIC_ID}/content/regional-and-local`,
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ changed: true });
    const [topicId, field, text, actor, precondition] = updateContent.mock.calls[0] ?? [];
    expect([topicId, field, text]).toEqual([
      TOPIC_ID,
      'regional-and-local',
      'First line\n\n- a point',
    ]);
    expect(actor).toEqual(testActor(response));
    expect(precondition.version).toBe(SHOWN_VERSION);
    expect(precondition.versionOf('Shown text')).toBe(SHOWN_VERSION);
  });

  it("takes a field's version from its own text alone", () => {
    expect(topicContentVersion('Some text')).toBe(editVersion({ content: 'Some text' }));
    expect(topicContentVersion('Some text')).not.toBe(topicContentVersion('Other text'));
  });

  it('accepts empty text, which clears the field', async () => {
    const updateContent = vi.fn().mockResolvedValue({ ok: true, changed: true });

    const response = await put(createTestApp({ updateContent }), { content: '   ' });

    expect(response.status).toBe(200);
    expect(updateContent.mock.calls[0]?.[2]).toBe('');
  });

  it('reports a save that changed nothing', async () => {
    const app = createTestApp({ updateContent: async () => ({ ok: true, changed: false }) });

    const response = await put(app, { content: 'Shown text' });

    expect(response.body).toEqual({ changed: false });
  });

  it('logs the save under the request id, without the text', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp({ updateContent: async () => ({ ok: true, changed: true }) }, logger);

    const response = await put(app, { content: 'Secret wording' });

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Topic page content updated',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        topicId: TOPIC_ID,
        field: 'overview-summary',
        changed: true,
        user: expect.objectContaining({ id: TEST_USER_ID }),
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('Secret wording');
  });

  it('rejects text over 10,000 characters with the field label in the message', async () => {
    const response = await put(
      createTestApp(),
      { content: 'a'.repeat(10_001) },
      `/api/internal/topics/${TOPIC_ID}/content/official-statistics`,
    );

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'validation_failed',
      fieldErrors: { content: 'Official statistics releases must be 10,000 characters or fewer' },
    });
  });

  it('rejects a malformed topic id', async () => {
    const response = await put(createTestApp(), { content: 'Text' }, PATH.replace(TOPIC_ID, 'x'));

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it('rejects a save without the version its form was shown', async () => {
    const response = await put(createTestApp(), { version: undefined, content: 'Text' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_version' });
  });

  it('answers a field a topic does not have with not found', async () => {
    const response = await put(
      createTestApp(),
      { content: 'Text' },
      `/api/internal/topics/${TOPIC_ID}/content/description`,
    );

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('answers a topic that does not exist with not found', async () => {
    const app = createTestApp({
      updateContent: async () => ({ ok: false, reason: 'not_found' }),
    });

    const response = await put(app, { content: 'Text' });

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it("refuses a save of a field someone changed since, with the field's current version", async () => {
    const current = topicContentVersion('Their text');
    const app = createTestApp({
      updateContent: async () => ({ ok: false, reason: 'changed', version: current }),
    });

    const response = await put(app, { content: 'My text' });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'changed', version: current });
  });
});
