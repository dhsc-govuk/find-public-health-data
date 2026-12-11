import { apiRolesOf } from '@fphd/auth';
import { request } from '@fphd/express/testing';
import { createCapturingLogger } from '@fphd/logger/testing';
import { describe, expect, it } from 'vitest';

import {
  type ApiSession,
  addFallbackHandlers,
  createApiApp,
  createBearerAuthenticator,
  refusalOf,
  requireUser,
} from './index.ts';
import { createTestTokens, TEST_TOKEN_AUDIENCE, TEST_TOKEN_ISSUER } from './testing.ts';

describe('refusalOf', () => {
  it('keeps the error code and the names of the refused fields, never their messages', () => {
    expect(
      refusalOf(400, {
        error: 'validation_failed',
        fieldErrors: { name: 'Enter a name', sourceId: 'Select a source for Life expectancy' },
      }),
    ).toEqual({ error: 'validation_failed', fields: ['name', 'sourceId'] });
  });

  it('names the parameters a public API problem lists, without the reasons', () => {
    expect(
      refusalOf(400, {
        error: 'invalid_parameter',
        invalid_params: [{ name: 'from', reason: 'must be a date that exists' }, { name: 'q' }],
      }),
    ).toEqual({ error: 'invalid_parameter', fields: ['from', 'q'] });
  });

  it('gives the error code alone when the answer names no fields', () => {
    expect(refusalOf(409, { error: 'changed', version: 'abc' })).toEqual({ error: 'changed' });
    expect(refusalOf(400, { error: 'validation_failed', fieldErrors: {} })).toEqual({
      error: 'validation_failed',
    });
  });

  it.each([
    ['a success', 200, { error: 'not_an_error' }],
    [
      'a server error, which the request line logs at error with its own detail',
      500,
      {
        error: 'internal_error',
      },
    ],
    ['an answer with no error code', 404, { message: 'missing' }],
    ['an answer that is not an object', 400, ['validation_failed']],
  ])('ignores %s', (_what, status, body) => {
    expect(refusalOf(status, body)).toBeUndefined();
  });
});

const tokens = await createTestTokens();

const publisher: ApiSession = {
  roles: apiRolesOf(['data-publisher']),
  sub: 'publisher-1',
  teams: ['team-1'],
};

const authenticator = createBearerAuthenticator({
  issuer: TEST_TOKEN_ISSUER,
  audience: TEST_TOKEN_AUDIENCE,
  keys: tokens.keys,
  resolve: async ({ oid }) => (oid === 'oid-1' ? publisher : undefined),
});

function createTestApp() {
  const { logger, lines } = createCapturingLogger('internal-api');
  const app = createApiApp({ logger, serviceName: 'internal-api' });

  app.post('/api/things', (_request, response) => {
    response.status(400).json({
      error: 'validation_failed',
      fieldErrors: { name: 'Enter a name' },
    });
  });
  app.get(
    '/api/things/:id/draft',
    requireUser(authenticator, () => true),
    (_request, response) => {
      response.status(404).json({ error: 'no_draft' });
    },
  );
  app.get(
    '/api/admin',
    requireUser(authenticator, () => false),
    (_request, response) => {
      response.status(200).json({});
    },
  );
  addFallbackHandlers(app);

  return { app, lines };
}

async function settled(lines: Record<string, unknown>[]) {
  // The line is written on the response's 'finish' event, after supertest has resolved.
  await new Promise((resolve) => setImmediate(resolve));
  return lines;
}

async function bearer(oid: string) {
  return `Bearer ${await tokens.sign({ oid, roles: ['Access'] })}`;
}

describe('refusalLogging', () => {
  it('names the error code and refused fields on the request line, never the values sent', async () => {
    const { app, lines } = createTestApp();

    const response = await request(app)
      .post('/api/things')
      .send({ name: 'Life expectancy at birth for Sunderland' });

    expect(await settled(lines)).toEqual([
      expect.objectContaining({
        req: expect.objectContaining({ id: response.headers['x-fphd-request-id'] }),
        res: { statusCode: 400 },
        refusal: { error: 'validation_failed', fields: ['name'] },
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain('Sunderland');
    expect(JSON.stringify(lines)).not.toContain('Enter a name');
  });

  it("names a 403's error code beside the user it refused", async () => {
    const { app, lines } = createTestApp();

    await request(app)
      .get('/api/admin')
      .set('Authorization', await bearer('oid-1'));

    expect(await settled(lines)).toEqual([
      expect.objectContaining({
        res: { statusCode: 403 },
        refusal: { error: 'forbidden' },
        user: { id: 'publisher-1', roles: publisher.roles },
      }),
    ]);
  });

  it('names the error code of a 403 for someone FPHD does not know, with no user', async () => {
    const { app, lines } = createTestApp();

    await request(app)
      .get('/api/admin')
      .set('Authorization', await bearer('oid-unknown'));

    expect(await settled(lines)).toEqual([
      expect.objectContaining({ res: { statusCode: 403 }, refusal: { error: 'unknown_user' } }),
    ]);
    expect(lines[0]).not.toHaveProperty('user');
  });

  it('names a 404 for an indicator with no draft, so it reads apart from a missing route', async () => {
    const { app, lines } = createTestApp();

    await request(app)
      .get('/api/things/1/draft')
      .set('Authorization', await bearer('oid-1'));
    await request(app).get('/api/nowhere');

    expect(
      (await settled(lines)).map((line) => [
        (line.res as { statusCode: number }).statusCode,
        line.refusal,
      ]),
    ).toEqual([
      [404, { error: 'no_draft' }],
      [404, { error: 'not_found' }],
    ]);
  });
});
