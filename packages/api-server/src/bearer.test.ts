import { apiRolesOf } from '@fphd/auth';
import { request } from '@fphd/express/testing';
import { createLogger } from '@fphd/logger';
import express, { type Express } from 'express';
import { describe, expect, it } from 'vitest';

import { createApiApp } from './app.ts';
import {
  type ApiSession,
  createBearerAuthenticator,
  DIRECTORY_REPORT,
  requireApiActor,
  requireApiSession,
  requireIdentity,
  requireScope,
  requireUser,
  requireVerifiedIdentity,
} from './bearer.ts';
import {
  createTestTokens,
  TEST_TOKEN_AUDIENCE,
  TEST_TOKEN_ISSUER,
  type TestTokenClaims,
  type TestTokens,
} from './testing.ts';

const logger = createLogger({ name: 'test-api', level: 'silent' });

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
  app.get(
    '/guarded-directory',
    requireUser(authenticator, () => true),
    requireScope(DIRECTORY_REPORT),
    (_request, response) => {
      response.status(204).end();
    },
  );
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

describe('requireScope', () => {
  it("admits a caller whose token carries the scope as well as the guard's", async () => {
    const claims = { oid: 'oid-1', roles: access };
    const get = async (scp: string) =>
      request(createGuardedApp())
        .get('/guarded-directory')
        .set('Authorization', await bearer({ ...claims, scp }));

    expect((await get(`access_as_user ${DIRECTORY_REPORT}`)).status).toBe(204);

    const refused = await get('access_as_user');
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: 'forbidden' });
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
