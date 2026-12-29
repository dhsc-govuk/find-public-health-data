import type { ReferenceRepository } from '@fphd/db';
import { createFakeRepositories } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import express, { type Express } from 'express';
import { describe, expect, it } from 'vitest';

import { expectToMatchSpec } from './openapi.testing.ts';
import { v0Routes } from './routes.ts';

const dataVersion = async () => '2026-11-01T00:00:00.000Z';

const stubs: Partial<ReferenceRepository> = {
  dataVersion,
  listGroups: async () => ({
    topics: [{ slug: 'smoking', name: 'Smoking', description: null, topicSlug: null }],
    classifications: [],
    valueTypes: [],
    sources: [],
  }),
};

// Behaviour every v0 route shares, tested once through /v0/topics.
function createTestApp(reference: Partial<ReferenceRepository> = stubs): Express {
  const app = express();

  app.use(v0Routes(createFakeRepositories({ reference })));

  return app;
}

describe('v0 formats', () => {
  it('returns CSV when the request names no format', async () => {
    const response = await request(createTestApp()).get('/v0/topics');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(response.text).toBe('slug,name,description,topic\r\nsmoking,Smoking,,\r\n');
  });

  it('returns CSV to a browser, which accepts anything after HTML', async () => {
    const response = await request(createTestApp())
      .get('/v0/topics')
      .set('Accept', 'text/html,application/xhtml+xml,*/*;q=0.8');

    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8');
  });

  it('returns JSON when Accept asks for it', async () => {
    const response = await request(createTestApp())
      .get('/v0/topics')
      .set('Accept', 'application/json');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: [{ slug: 'smoking', name: 'Smoking', description: null, topic: null }],
    });
  });

  it('refuses a format the route cannot return', async () => {
    const response = await request(createTestApp()).get('/v0/topics').set('Accept', 'text/html');

    expect(response.status).toBe(406);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body.error).toBe('not_acceptable');
    expectToMatchSpec('/v0/topics', 406, response.body, 'application/problem+json');
  });

  it.each([
    ['a format it cannot return', '/v0/topics', 'text/html', 406],
    ['a parameter it does not take', '/v0/topics?colour=blue', 'application/json', 400],
  ])('sends Vary: Accept when it refuses %s', async (_case, path, accept, status) => {
    const response = await request(createTestApp()).get(path).set('Accept', accept);

    expect(response.status).toBe(status);
    expect(response.headers.vary).toBe('Accept');
  });

  it('sends Vary: Accept on a preflight', async () => {
    const response = await request(createTestApp()).options('/v0/topics');

    expect(response.status).toBe(204);
    expect(response.headers.vary).toBe('Accept');
  });
});

describe('v0 parameters', () => {
  it('rejects a parameter the route does not take', async () => {
    const response = await request(createTestApp()).get('/v0/topics?typ=topic');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: 'unknown_parameter',
      invalid_params: [{ name: 'typ', reason: 'unknown parameter' }],
    });
    expectToMatchSpec('/v0/topics', 400, response.body, 'application/problem+json');
  });

  it('rejects a parameter sent in camelCase', async () => {
    const response = await request(createTestApp()).get('/v0/indicators?shortId=108');

    expect(response.status).toBe(400);
    expect(response.body.invalid_params).toEqual([
      { name: 'shortId', reason: 'unknown parameter' },
    ]);
  });

  it('rejects a parameter given more than once', async () => {
    const response = await request(createTestApp()).get('/v0/topics?q=smoking&q=alcohol');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: 'invalid_parameter',
      invalid_params: [{ name: 'q', reason: 'given more than once' }],
    });
  });

  it('rejects an invalid value', async () => {
    const response = await request(createTestApp()).get('/v0/topics?q=%20');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: 'invalid_parameter',
      invalid_params: [{ name: 'q' }],
    });
  });
});

describe('v0 caching', () => {
  it('sends an ETag, Cache-Control and Vary: Accept', async () => {
    const response = await request(createTestApp()).get('/v0/topics');

    expect(response.headers.etag).toMatch(/^W\/"[\w-]+"$/);
    expect(response.headers['cache-control']).toBe('public, max-age=300');
    expect(response.headers.vary).toBe('Accept');
  });

  it('answers 304 to a matching If-None-Match without reading the data', async () => {
    const app = createTestApp();
    const first = await request(app).get('/v0/topics');
    // listGroups isn't stubbed, so reading the data would fail the request.
    const versionOnly = createTestApp({ dataVersion });

    const response = await request(versionOnly)
      .get('/v0/topics')
      .set('If-None-Match', String(first.headers.etag));

    expect(response.status).toBe(304);
  });

  it('gives each format its own ETag', async () => {
    const app = createTestApp();
    const csv = await request(app).get('/v0/topics');
    const json = await request(app).get('/v0/topics').set('Accept', 'application/json');

    expect(csv.headers.etag).not.toBe(json.headers.etag);
  });

  it('changes the ETag when the data changes', async () => {
    const before = await request(createTestApp()).get('/v0/topics');
    const after = await request(
      createTestApp({ ...stubs, dataVersion: async () => '2026-11-02T00:00:00.000Z' }),
    ).get('/v0/topics');

    expect(before.headers.etag).not.toBe(after.headers.etag);
  });
});

describe('v0 cross-origin requests', () => {
  it('allows any origin and exposes the headers a client reads', async () => {
    const response = await request(createTestApp()).get('/v0/topics');

    expect(response.headers['access-control-allow-origin']).toBe('*');
    expect(response.headers['access-control-expose-headers']).toBe('ETag, Link');
  });

  it('allows any origin to read a 304 or an error', async () => {
    const app = createTestApp();
    const { etag } = (await request(app).get('/v0/topics')).headers;
    const notModified = await request(app)
      .get('/v0/topics')
      .set('If-None-Match', etag ?? '');
    const notFound = await request(app).get('/v0/nothing-here');

    expect(notModified.status).toBe(304);
    expect(notModified.headers['access-control-allow-origin']).toBe('*');
    expect(notFound.status).toBe(404);
    expect(notFound.headers['access-control-allow-origin']).toBe('*');
  });

  it('answers a preflight request', async () => {
    const response = await request(createTestApp()).options('/v0/topics');

    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-headers']).toBe('Accept, If-None-Match');
  });
});

describe('v0 errors', () => {
  it('answers an unknown path with a 404 problem', async () => {
    const response = await request(createTestApp()).get('/v0/nothing-here');

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      error: 'not_found',
    });
  });

  it('answers a thrown error with a 500 problem', async () => {
    const app = createTestApp({
      dataVersion,
      listGroups: async () => {
        throw new Error('boom');
      },
    });

    const response = await request(app).get('/v0/topics');
    const answered = await request(createTestApp()).get('/v0/topics');

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({ status: 500, error: 'internal_error' });
    expectToMatchSpec('/v0/topics', 500, response.body, 'application/problem+json');
    // Express gives the problem an ETag of its own, so the route's ETag never earns a 304 for a 500.
    expect(response.headers.etag).not.toBe(answered.headers.etag);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('leaves paths outside /v0 to the app', async () => {
    const response = await request(createTestApp()).get('/api/topics');

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).not.toMatch(/problem/);
  });
});

describe('GET /v0/openapi.yaml', () => {
  it('serves the spec', async () => {
    const response = await request(createTestApp()).get('/v0/openapi.yaml');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^application\/yaml/);
    expect(response.text).toMatch(/^openapi: 3\.1\.0/);
  });
});
