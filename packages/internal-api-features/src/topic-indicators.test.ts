import { request } from '@fphd/express/testing';
import type { Logger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import type { Express } from 'express';
import { describe, expect, it } from 'vitest';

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
import { internalTopicIndicatorsRouter } from './topic-indicators.ts';

const TOPIC_ID = '00000000-0000-7000-8000-000000000001';
const INDICATOR_ID = '00000000-0000-7000-8000-000000000002';
const OTHER_INDICATOR_ID = '00000000-0000-7000-8000-000000000003';
const SUBTOPIC_ID = '00000000-0000-7000-8000-000000000004';

const INDICATORS = `/api/internal/topics/${TOPIC_ID}/indicators`;
const TAGGABLE = `/api/internal/topics/${TOPIC_ID}/taggable-indicators`;
const INDICATOR = `${INDICATORS}/${INDICATOR_ID}`;
const HIGHLIGHT = `${INDICATOR}/highlight`;

const indicators = [{ id: INDICATOR_ID, name: 'Smoking prevalence' }];

function createTestApp(
  overrides: FakeInternalRepositoryOverrides['topics'] = {},
  logger?: Logger,
): Express {
  const repositories = createFakeInternalRepositories({ topics: overrides });

  return createRouterTestApp(
    internalTopicIndicatorsRouter(repositories.topics, testAuthenticator),
    logger,
  );
}

function adminAuthorization(roles: readonly string[] = ['data-publisher', 'core-admin']) {
  return testAuthorization(roles);
}

describe('the topic indicators surface', () => {
  const paths = [
    ['get', INDICATORS],
    ['get', TAGGABLE],
    ['post', INDICATORS],
    ['delete', INDICATOR],
    ['put', HIGHLIGHT],
  ] as const;

  it.each(paths)('rejects an anonymous %s %s', async (method, path) => {
    const response = await request(createTestApp())[method](path);

    expect(response.status).toBe(401);
  });

  it.each(paths)('rejects a signed-in non-admin %s %s', async (method, path) => {
    const response = await request(createTestApp())
      [method](path)
      .set('Authorization', await adminAuthorization(['data-publisher']));

    expect(response.status).toBe(403);
  });
});

describe.each([
  ['GET /api/internal/topics/:id/indicators', INDICATORS, 'listIndicators'],
  ['GET /api/internal/topics/:id/taggable-indicators', TAGGABLE, 'listTaggableIndicators'],
] as const)('%s', (_name, path, method) => {
  it("answers the topic's list", async () => {
    let asked: string | undefined;
    const app = createTestApp({
      [method]: async (topicId: string) => {
        asked = topicId;
        return indicators;
      },
    });

    const response = await request(app)
      .get(path)
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ indicators });
    expect(asked).toBe(TOPIC_ID);
  });

  it('answers a 404 for a topic that does not exist', async () => {
    const app = createTestApp({ [method]: async () => undefined });

    const response = await request(app)
      .get(path)
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(404);
  });

  it('refuses a malformed topic id', async () => {
    const response = await request(createTestApp())
      .get(path.replace(TOPIC_ID, 'not-a-uuid'))
      .set('Authorization', await adminAuthorization());

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });
});

describe('POST /api/internal/topics/:id/indicators', () => {
  const tags = [
    { indicatorId: INDICATOR_ID, subtopicId: SUBTOPIC_ID },
    { indicatorId: OTHER_INDICATOR_ID, subtopicId: null },
  ];

  async function post(app: Express, body: unknown, path = INDICATORS) {
    return request(app)
      .post(path)
      .set('Authorization', await adminAuthorization())
      .send(body as object);
  }

  it('tags the indicators to the topic, as the signed-in user', async () => {
    let asked: unknown;
    const app = createTestApp({
      tagIndicators: async (topicId, submitted, actor) => {
        asked = { topicId, submitted, actor };
        return { ok: true, tagged: 2 };
      },
    });

    const response = await post(app, { tags });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ tagged: 2 });
    expect(asked).toEqual({ topicId: TOPIC_ID, submitted: tags, actor: testActor(response) });
  });

  it('logs how many were asked for and how many were tagged', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp({ tagIndicators: async () => ({ ok: true, tagged: 1 }) }, logger);

    const response = await post(app, { tags });

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'Indicators tagged to topic',
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        topicId: TOPIC_ID,
        asked: 2,
        tagged: 1,
        user: expect.objectContaining({ id: TEST_USER_ID }),
      }),
    ]);
  });

  it.each([
    ['no indicators', { tags: [] }],
    ['an indicator twice', { tags: [tags[0], { ...tags[0], subtopicId: null }] }],
    ['a malformed indicator id', { tags: [{ indicatorId: 'nope', subtopicId: null }] }],
    ['no sub-topic answer', { tags: [{ indicatorId: INDICATOR_ID }] }],
  ])('refuses a list with %s', async (_case, body) => {
    const response = await post(createTestApp(), body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'validation_failed' });
  });

  it('refuses a malformed topic id', async () => {
    const response = await post(
      createTestApp(),
      { tags },
      INDICATORS.replace(TOPIC_ID, 'not-a-uuid'),
    );

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it('answers a 404 for a topic that does not exist', async () => {
    const app = createTestApp({ tagIndicators: async () => ({ ok: false, reason: 'not_found' }) });

    expect((await post(app, { tags })).status).toBe(404);
  });

  it('refuses a sub-topic the topic no longer has with a 409', async () => {
    const app = createTestApp({
      tagIndicators: async () => ({ ok: false, reason: 'unknown_subtopic' }),
    });

    const response = await post(app, { tags });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'unknown_subtopic' });
  });

  it('refuses an indicator never published with a 409 that names it', async () => {
    const app = createTestApp({
      tagIndicators: async () => ({
        ok: false,
        reason: 'not_published',
        indicatorIds: [OTHER_INDICATOR_ID],
      }),
    });

    const response = await post(app, { tags });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'not_published', indicatorIds: [OTHER_INDICATOR_ID] });
  });
});

describe('DELETE /api/internal/topics/:id/indicators/:indicatorId', () => {
  async function del(app: Express, path = INDICATOR) {
    return request(app)
      .delete(path)
      .set('Authorization', await adminAuthorization());
  }

  it('untags the indicator from the topic, as the signed-in user', async () => {
    let asked: unknown;
    const app = createTestApp({
      untagIndicator: async (topicId, indicatorId, actor) => {
        asked = { topicId, indicatorId, actor };
        return { ok: true, changed: true };
      },
    });

    const response = await del(app);

    expect(response.status).toBe(204);
    expect(asked).toEqual({
      topicId: TOPIC_ID,
      indicatorId: INDICATOR_ID,
      actor: testActor(response),
    });
  });

  it('logs the untag', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp(
      { untagIndicator: async () => ({ ok: true, changed: true }) },
      logger,
    );

    await del(app);

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        msg: 'Indicator untagged from topic',
        topicId: TOPIC_ID,
        indicatorId: INDICATOR_ID,
      }),
    ]);
  });

  it('refuses, logging nothing, when the topic does not have the indicator', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp(
      { untagIndicator: async () => ({ ok: true, changed: false }) },
      logger,
    );

    const response = await del(app);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'not_tagged' });
    expect(await handlerLogLines(lines)).toEqual([]);
  });

  it("refuses, logging nothing, to untag the indicator's only topic", async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp(
      { untagIndicator: async () => ({ ok: false, reason: 'last_topic' }) },
      logger,
    );

    const response = await del(app);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'last_topic' });
    expect(await handlerLogLines(lines)).toEqual([]);
  });

  it('answers a 404 for a topic that does not exist', async () => {
    const app = createTestApp({
      untagIndicator: async () => ({ ok: false, reason: 'not_found' }),
    });

    expect((await del(app)).status).toBe(404);
  });

  it('refuses a malformed indicator id', async () => {
    expect((await del(createTestApp(), `${INDICATORS}/not-a-uuid`)).status).toBe(400);
  });
});

describe('PUT /api/internal/topics/:id/indicators/:indicatorId/highlight', () => {
  async function put(app: Express, body: unknown, path = HIGHLIGHT) {
    return request(app)
      .put(path)
      .set('Authorization', await adminAuthorization())
      .send(body as object);
  }

  it.each([true, false])(
    'sets the highlight to %s, as the signed-in user, and says whether it changed',
    async (highlighted) => {
      let asked: unknown;
      const app = createTestApp({
        setIndicatorHighlighted: async (topicId, indicatorId, value, actor) => {
          asked = { topicId, indicatorId, value, actor };
          return { ok: true, changed: true };
        },
      });

      const response = await put(app, { highlighted });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ changed: true });
      expect(asked).toEqual({
        topicId: TOPIC_ID,
        indicatorId: INDICATOR_ID,
        value: highlighted,
        actor: testActor(response),
      });
    },
  );

  it('logs the change', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = createTestApp(
      { setIndicatorHighlighted: async () => ({ ok: true, changed: false }) },
      logger,
    );

    await put(app, { highlighted: true });

    expect(await handlerLogLines(lines)).toEqual([
      expect.objectContaining({
        msg: 'Indicator highlight set',
        topicId: TOPIC_ID,
        indicatorId: INDICATOR_ID,
        highlighted: true,
        changed: false,
      }),
    ]);
  });

  it('refuses to highlight an indicator the topic does not have', async () => {
    const app = createTestApp({
      setIndicatorHighlighted: async () => ({ ok: false, reason: 'not_tagged' }),
    });

    const response = await put(app, { highlighted: true });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'not_tagged' });
  });

  it('answers a 404 for a topic that does not exist', async () => {
    const app = createTestApp({
      setIndicatorHighlighted: async () => ({ ok: false, reason: 'not_found' }),
    });

    expect((await put(app, { highlighted: true })).status).toBe(404);
  });

  it.each([
    [
      'a malformed topic id',
      `/api/internal/topics/not-a-uuid/indicators/${INDICATOR_ID}/highlight`,
    ],
    ['a malformed indicator id', `${INDICATORS}/not-a-uuid/highlight`],
  ])('answers a 400 for %s without calling the repository', async (_case, path) => {
    const response = await put(createTestApp(), { highlighted: true }, path);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_id' });
  });

  it.each([{}, { highlighted: 'yes' }])('refuses the body %j', async (body) => {
    const response = await put(createTestApp(), body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'validation_failed' });
  });
});
