import { apiRolesOf } from '@fphd/auth';
import { request } from '@fphd/express/testing';
import { createLogger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import express, { type Express } from 'express';
import { describe, expect, it } from 'vitest';

import {
  type ApiSession,
  addFallbackHandlers,
  createApiApp,
  createBearerAuthenticator,
  DIRECTORY_REPORT,
  requireApiActor,
  requireApiSession,
  requireIdentity,
  requireUser,
  requireVerifiedIdentity,
} from './index.ts';
import {
  createTestTokens,
  TEST_TOKEN_AUDIENCE,
  TEST_TOKEN_ISSUER,
  type TestTokenClaims,
  type TestTokens,
} from './testing.ts';

const logger = createLogger({ name: 'test-api', level: 'silent' });

describe('API server', () => {
  // The probes themselves are `@fphd/express`'s; this only asserts an API app is built on it,
  // and passes its own name through.
  it('serves the shared probes under its own service name', async () => {
    const app = createApiApp({ logger, serviceName: 'test-api' });

    const live = await request(app).get('/livez');
    const ready = await request(app).get('/readyz');

    expect(live.status).toBe(200);
    expect(ready.status).toBe(200);
    expect(live.body).toEqual({ status: 'ok', service: 'test-api' });
  });

  it('sends the security headers that apply to a JSON response too', async () => {
    const app = createApiApp({ logger, serviceName: 'test-api' });

    const response = await request(app).get('/api');

    expect(response.headers['strict-transport-security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sends the Cache-Control it was given, and none without one', async () => {
    const noStore = createApiApp({ logger, serviceName: 'test-api', cacheControl: 'no-store' });
    const plain = createApiApp({ logger, serviceName: 'test-api' });

    const withHeader = await request(noStore).get('/api');
    const withoutHeader = await request(plain).get('/api');

    expect(withHeader.headers['cache-control']).toBe('no-store');
    expect(withoutHeader.headers['cache-control']).toBeUndefined();
  });

  it('serves only the shared public route table', async () => {
    const app = createApiApp({ logger, serviceName: 'test-api' });
    addFallbackHandlers(app);

    const publicResponse = await request(app).get('/api');
    const internalResponse = await request(app).get('/api/internal');

    expect(publicResponse.status).toBe(200);
    expect(internalResponse.status).toBe(404);
  });

  // The line's shape is `@fphd/express`'s; this asserts an API app writes one at all, under its
  // own name, which is what FPH-316's verification found missing.
  describe('compression', () => {
    // Over the middleware's 1 KB threshold, with a Content-Length known before it is sent.
    const large = { items: Array.from({ length: 200 }, (_, index) => `item ${index}`) };

    function appWith(compress?: boolean) {
      const app = createApiApp({
        logger,
        serviceName: 'test-api',
        ...(compress === undefined ? {} : { compress }),
      });
      app.get('/api/large', (_request, response) => {
        response.json(large);
      });
      app.get('/api/small', (_request, response) => {
        response.json({ ok: true });
      });
      return app;
    }

    it.each([
      ['br', 'gzip, deflate, br'],
      ['gzip', 'gzip, deflate'],
    ])('sends a large response with %s to a client that accepts it', async (encoding, accepted) => {
      const response = await request(appWith(true))
        .get('/api/large')
        .set('Accept-Encoding', accepted);

      expect(response.headers['content-encoding']).toBe(encoding);
      expect(response.headers.vary).toBe('Accept-Encoding');
      expect(response.body).toEqual(large);
    });

    it('sends a response under 1 KB uncompressed', async () => {
      const response = await request(appWith(true)).get('/api/small').set('Accept-Encoding', 'br');

      expect(response.headers['content-encoding']).toBeUndefined();
    });

    it('sends every response uncompressed unless asked to compress', async () => {
      const response = await request(appWith()).get('/api/large').set('Accept-Encoding', 'br');

      expect(response.headers['content-encoding']).toBeUndefined();
      expect(response.headers.vary).toBeUndefined();
    });
  });

  it('logs each request through the logger it was given', async () => {
    const { logger, lines } = createCapturingLogger('test-api');
    const app = createApiApp({ logger, serviceName: 'test-api' });
    addFallbackHandlers(app);

    await request(app).get('/api');
    await request(app).get('/api/nowhere');
    await request(app).get('/livez');
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ name: 'test-api', req: { method: 'GET', url: '/api' } });
    expect(lines[1]).toMatchObject({ res: { statusCode: 404 } });
  });

  it('logs a call under the id the web app forwarded', async () => {
    const { logger, lines } = createCapturingLogger('test-api');
    const app = createApiApp({ logger, serviceName: 'test-api' });

    await request(app).get('/api').set('X-Fphd-Request-Id', '019924a1-2c40-7000-8000-000000000001');
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines[0]).toMatchObject({ req: { id: '019924a1-2c40-7000-8000-000000000001' } });
  });
});

describe('addFallbackHandlers', () => {
  function createLoggingApp(): { app: Express; lines: Record<string, unknown>[] } {
    const { logger, lines } = createCapturingLogger('test-api');
    const app = createApiApp({ logger, serviceName: 'test-api' });

    app.post('/api/echo', (request, response) => {
      response.status(200).json(request.body);
    });
    app.get('/api/broken', async () => {
      throw new Error('The repository failed');
    });
    app.get('/api/borrowed-type', async () => {
      throw Object.assign(new Error('Not from body-parser'), { type: 'entity.parse.failed' });
    });
    addFallbackHandlers(app);

    return { app, lines };
  }

  it('answers a thrown error with a JSON 500 and logs the error on the request line', async () => {
    const { app, lines } = createLoggingApp();

    const response = await request(app).get('/api/broken');
    await new Promise((resolve) => setImmediate(resolve));

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'internal_error' });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 50,
      req: { id: response.get('X-Fphd-Request-Id') },
      err: { message: 'The repository failed' },
    });
  });

  it('refuses a body that is not JSON with a JSON 400', async () => {
    const response = await request(createLoggingApp().app)
      .post('/api/echo')
      .set('Content-Type', 'application/json')
      .send('{"name":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_json' });
  });

  it('answers a 500 for an error that only shares a body-parser type', async () => {
    const response = await request(createLoggingApp().app).get('/api/borrowed-type');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'internal_error' });
  });

  it('refuses a body over the size limit with a JSON 413', async () => {
    const response = await request(createLoggingApp().app)
      .post('/api/echo')
      .send({ name: 'x'.repeat(200_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: 'payload_too_large' });
  });

  describe('with a route that raises its own body limit', () => {
    function createApp() {
      const app = createApiApp({
        logger,
        serviceName: 'test-api',
        bodyLimits: [{ path: '/api/things/:id/notes', limit: '300kb' }],
      });
      app.post(['/api/things/:id/notes', '/api/things/:id/other'], (request, response) => {
        response.status(200).json({ length: String(request.body.name).length });
      });
      addFallbackHandlers(app);
      return app;
    }

    it('reads a body over the default limit on that route', async () => {
      const response = await request(createApp())
        .post('/api/things/1/notes')
        .send({ name: 'x'.repeat(200_000) });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ length: 200_000 });
    });

    it('refuses a body over its own limit there', async () => {
      const response = await request(createApp())
        .post('/api/things/1/notes')
        .send({ name: 'x'.repeat(400_000) });

      expect(response.status).toBe(413);
      expect(response.body).toEqual({ error: 'payload_too_large' });
    });

    it('keeps the default limit on every other route', async () => {
      const response = await request(createApp())
        .post('/api/things/1/other')
        .send({ name: 'x'.repeat(200_000) });

      expect(response.status).toBe(413);
    });
  });
});

const tokens = await createTestTokens();

const people: Record<string, ApiSession> = {
  'oid-1': { roles: apiRolesOf(['data-publisher']), sub: 'publisher-1', teams: ['team-1'] },
  'oid-2': { roles: apiRolesOf(['data-publisher']), sub: 'elsewhere', teams: ['team-2'] },
};

const authenticator = createBearerAuthenticator({
  issuer: TEST_TOKEN_ISSUER,
  audience: TEST_TOKEN_AUDIENCE,
  keys: tokens.keys,
  resolve: async ({ oid }) => people[oid],
});

function createGuardedApp(): Express {
  const app = express();

  app.get(
    '/guarded',
    requireUser(authenticator, (asking) => asking.teams.includes('team-1')),
    (_request, response) => {
      response.status(200).json(requireApiSession(response));
    },
  );
  app.get('/directory', requireIdentity(authenticator, DIRECTORY_REPORT), (_request, response) => {
    response.status(200).json(requireVerifiedIdentity(response));
  });
  app.get('/unguarded', (_request, response) => {
    response.status(200).json(requireApiSession(response));
  });

  return app;
}

async function bearer(claims: TestTokenClaims, options?: Parameters<TestTokens['sign']>[1]) {
  return `Bearer ${await tokens.sign(claims, options)}`;
}

const access = ['Access'];

describe('requireUser', () => {
  it('refuses a request carrying no token, and says a bearer token is wanted', async () => {
    const response = await request(createGuardedApp()).get('/guarded');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'authentication_required' });
    expect(response.get('WWW-Authenticate')).toBe('Bearer');
  });

  it.each([
    ['is not a bearer token', 'Basic dXNlcjpwYXNz'],
    ['is not a JWT', 'Bearer not-a-jwt'],
  ])('refuses a token that %s', async (_what, header) => {
    const response = await request(createGuardedApp()).get('/guarded').set('Authorization', header);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'invalid_token' });
    expect(response.get('WWW-Authenticate')).toBe('Bearer error="invalid_token"');
  });

  it.each([
    ['from another issuer', { issuer: 'https://elsewhere.example.test/' }],
    ['for another API', { audience: 'another-api' }],
    ['that has expired', { expiresIn: '-1m' }],
  ])('refuses a token %s', async (_what, options) => {
    const response = await request(createGuardedApp())
      .get('/guarded')
      .set('Authorization', await bearer({ oid: 'oid-1', roles: access }, options));

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'invalid_token' });
  });

  it('refuses a token signed with another key', async () => {
    const others = await createTestTokens();
    const response = await request(createGuardedApp())
      .get('/guarded')
      .set('Authorization', `Bearer ${await others.sign({ oid: 'oid-1', roles: access })}`);

    expect(response.status).toBe(401);
  });

  it("refuses a token without the Access role, or without the route's scope", async () => {
    for (const claims of [
      { oid: 'oid-1', roles: [] },
      { oid: 'oid-1', roles: access, scp: DIRECTORY_REPORT },
    ]) {
      const response = await request(createGuardedApp())
        .get('/guarded')
        .set('Authorization', await bearer(claims));

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ error: 'forbidden' });
    }
  });

  it('refuses someone FPHD does not know yet', async () => {
    const response = await request(createGuardedApp())
      .get('/guarded')
      .set('Authorization', await bearer({ oid: 'oid-unknown', roles: access }));

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'unknown_user' });
  });

  it('refuses a user its check refuses', async () => {
    const response = await request(createGuardedApp())
      .get('/guarded')
      .set('Authorization', await bearer({ oid: 'oid-2', roles: access }));

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'forbidden' });
  });

  it("hands FPHD's user to the handler behind it", async () => {
    const response = await request(createGuardedApp())
      .get('/guarded')
      .set('Authorization', await bearer({ oid: 'oid-1', roles: access }));

    expect(response.status).toBe(200);
    expect(response.body).toEqual(people['oid-1']);
  });
});

describe('requireIdentity', () => {
  it('admits a token with the scope, whether FPHD knows the person or not', async () => {
    const response = await request(createGuardedApp())
      .get('/directory')
      .set(
        'Authorization',
        await bearer({ oid: 'oid-unknown', roles: access, groups: ['g'], scp: DIRECTORY_REPORT }),
      );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      oid: 'oid-unknown',
      roles: access,
      groupIds: ['g'],
      scopes: [DIRECTORY_REPORT],
    });
  });

  it('refuses a token without the scope', async () => {
    const response = await request(createGuardedApp())
      .get('/directory')
      .set('Authorization', await bearer({ oid: 'oid-1', roles: access }));

    expect(response.status).toBe(403);
  });
});

describe('requireApiSession', () => {
  it('fails loudly in a handler no guard runs before', async () => {
    const response = await request(createGuardedApp()).get('/unguarded');

    expect(response.status).toBe(500);
  });
});

describe('requireApiActor', () => {
  const admitsAnyone = () => true;

  it("gives the signed-in user and the request's id", async () => {
    const app = createApiApp({ logger, serviceName: 'test-api' });
    app.get('/acting', requireUser(authenticator, admitsAnyone), (request, response) => {
      response.status(200).json(requireApiActor(request, response));
    });

    const response = await request(app)
      .get('/acting')
      .set('Authorization', await bearer({ oid: 'oid-1', roles: access }));

    expect(response.body).toEqual({
      userId: 'publisher-1',
      requestId: response.headers['x-fphd-request-id'],
    });
  });

  it('gives no request id where nothing assigned one', async () => {
    const app = express();
    app.get('/acting', requireUser(authenticator, admitsAnyone), (request, response) => {
      response.status(200).json(requireApiActor(request, response));
    });

    const response = await request(app)
      .get('/acting')
      .set('Authorization', await bearer({ oid: 'oid-1', roles: access }));

    expect(response.body).toEqual({ userId: 'publisher-1', requestId: null });
  });
});
