import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { fakeUsers } from '@fphd/auth';
import { createMockOidcProvider } from '@fphd/mock-oidc';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  accessTokenOf,
  createOidcAuth,
  type OidcAuthOptions,
  type SignedInTokens,
  type SignInOutcome,
  webSessionOf,
} from './oidc-auth.ts';
import { createMemorySessionStore } from './session-store.ts';

const CLIENT_ID = 'web-client';
const [someone] = fakeUsers;
if (someone === undefined) throw new Error('No fake users');
const { oid } = someone;

const user = {
  sub: someone.id,
  roles: someone.roles,
  teams: someone.teamIds,
  teamNames: {},
  name: someone.name,
  webRoles: someone.webRoles,
};

let issuerServer: Server;
let issuer: string;

beforeAll(async () => {
  issuerServer = createServer();
  await new Promise<void>((resolve) => issuerServer.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${(issuerServer.address() as AddressInfo).port}/fphd`;
  issuerServer.on(
    'request',
    await createMockOidcProvider({
      issuer,
      clientId: CLIENT_ID,
      apiAudience: 'api-client',
      tokenSeconds: 3600,
      users: fakeUsers,
    }),
  );
});

afterAll(async () => {
  await new Promise((resolve) => issuerServer.close(resolve));
});

/** internal-web's sign-in routes in front of a page that says who is signed in. */
async function startApp(options: Partial<OidcAuthOptions> = {}) {
  let now = Date.now();
  const onTokens = vi.fn(async (_tokens: SignedInTokens): Promise<SignInOutcome> => ({ user }));
  const onError = vi.fn();
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    await createOidcAuth({
      issuer,
      clientId: CLIENT_ID,
      apiScopes: ['access_as_user'],
      store: createMemorySessionStore(() => now),
      cookieName: 'session',
      secure: false,
      idleSeconds: 3600,
      maxSeconds: 12 * 3600,
      isPagePath: () => true,
      onTokens,
      onError,
      refusedPath: '/access-denied',
      failedPath: '/sign-in-failed',
      clock: () => now,
      ...options,
    }),
  );
  app.get('/whoami', (_request, response) => {
    response.json({ user: webSessionOf(response) ?? null, token: accessTokenOf(response) ?? null });
  });

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    onTokens,
    onError,
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function cookieOf(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

/** Starts signing in, as the browser does, and answers the mock's sign-in address and cookie. */
async function startSignIn(app: { url: string }, headers: Record<string, string> = {}) {
  const started = await fetch(`${app.url}/auth/sign-in?returnTo=%2Fdashboard`, {
    headers,
    redirect: 'manual',
  });
  return {
    authorizeUrl: new URL(started.headers.get('location') ?? ''),
    cookie: cookieOf(started),
  };
}

/** Chooses the fake user on the mock's page, and answers the callback address it sends back to. */
async function chooseUser(authorizeUrl: URL): Promise<string> {
  const form = new URLSearchParams(authorizeUrl.searchParams);
  form.set('user', oid);
  const chosen = await fetch(`${authorizeUrl.origin}${authorizeUrl.pathname}`, {
    method: 'POST',
    body: form,
    redirect: 'manual',
  });
  return chosen.headers.get('location') ?? '';
}

async function signIn(app: { url: string }) {
  const { authorizeUrl, cookie } = await startSignIn(app);
  const callback = await fetch(await chooseUser(authorizeUrl), {
    headers: { cookie },
    redirect: 'manual',
  });
  return { response: callback, cookie: cookieOf(callback) };
}

async function whoami(app: { url: string }, cookie: string) {
  const response = await fetch(`${app.url}/whoami`, { headers: { cookie } });
  return {
    body: (await response.json()) as { user: unknown; token: string | null },
    cookie: cookieOf(response),
  };
}

describe('createOidcAuth', () => {
  let app: Awaited<ReturnType<typeof startApp>>;

  beforeEach(async () => {
    app = await startApp();
    return () => app.close();
  });

  it('signs someone in and returns them to the page they asked for', async () => {
    const { response, cookie } = await signIn(app);

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/dashboard');
    const { body } = await whoami(app, cookie);
    expect(body.user).toEqual(user);
    expect(body.token).toEqual(expect.any(String));
    expect(app.onTokens).toHaveBeenCalledOnce();
  });

  it('sends someone the app refuses to the refused page, without a session', async () => {
    app.onTokens.mockResolvedValueOnce({ refused: true });
    const { response, cookie } = await signIn(app);

    expect(response.headers.get('location')).toBe('/access-denied');
    expect((await whoami(app, cookie)).body.user).toBeNull();
  });

  it('refuses a callback whose state differs, sending the browser to the failed page', async () => {
    const { authorizeUrl, cookie } = await startSignIn(app);
    const callback = new URL(await chooseUser(authorizeUrl));
    callback.searchParams.set('state', 'not-the-state');

    const response = await fetch(callback, { headers: { cookie }, redirect: 'manual' });

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/sign-in-failed');
    expect(app.onTokens).not.toHaveBeenCalled();
  });

  it('sends someone who cancels at the issuer to the failed page', async () => {
    const { authorizeUrl, cookie } = await startSignIn(app);
    const callback = new URL(`${app.url}/auth/callback`);
    callback.searchParams.set('error', 'access_denied');
    callback.searchParams.set('state', authorizeUrl.searchParams.get('state') ?? '');

    const response = await fetch(callback, { headers: { cookie }, redirect: 'manual' });

    expect(response.headers.get('location')).toBe('/sign-in-failed');
  });

  it('ends a session left unused for longer than the idle limit', async () => {
    const { cookie } = await signIn(app);
    app.advance(3601 * 1000);

    expect((await whoami(app, cookie)).body.user).toBeNull();
  });

  it('ends a session at the absolute limit, however recently it was used', async () => {
    const { cookie } = await signIn(app);
    // Every 50 minutes, so never idle for an hour, until past 12 hours.
    for (let step = 0; step < 15; step++) {
      app.advance(50 * 60 * 1000);
      await whoami(app, cookie);
    }

    expect((await whoami(app, cookie)).body.user).toBeNull();
  });

  it('renews the tokens shortly before they expire, and asks the app again who the person is', async () => {
    const { cookie } = await signIn(app);
    app.advance(56 * 60 * 1000);

    const { body } = await whoami(app, cookie);

    expect(body.user).toEqual(user);
    expect(app.onTokens).toHaveBeenCalledTimes(2);
    expect(app.onTokens.mock.calls[1]?.[0].accessToken).toEqual(expect.any(String));
  });

  it('keeps the session through a renewal failure while the token lasts, and tries again', async () => {
    const { cookie } = await signIn(app);
    app.advance(56 * 60 * 1000);
    app.onTokens.mockRejectedValueOnce(new Error('The API answered 500'));

    expect((await whoami(app, cookie)).body.user).toEqual(user);
    expect(app.onError).toHaveBeenCalledWith(expect.any(Error), 'renewal');
    expect((await whoami(app, cookie)).body.user).toEqual(user);
    expect(app.onTokens).toHaveBeenCalledTimes(3);
  });

  it('ends the session when renewal fails once the token has expired', async () => {
    const { cookie } = await signIn(app);
    app.advance(61 * 60 * 1000);
    app.onTokens.mockRejectedValueOnce(new Error('The API answered 500'));

    expect((await whoami(app, cookie)).body.user).toBeNull();
  });

  it('ends the session when the app refuses the person at renewal', async () => {
    const { cookie } = await signIn(app);
    app.advance(56 * 60 * 1000);
    app.onTokens.mockResolvedValueOnce({ refused: true });

    expect((await whoami(app, cookie)).body.user).toBeNull();
  });

  it('signs out through the issuer, returning to the start page', async () => {
    const { cookie } = await signIn(app);

    const response = await fetch(`${app.url}/auth/sign-out`, {
      method: 'POST',
      headers: { cookie, origin: app.url },
      redirect: 'manual',
    });

    expect(response.status).toBe(303);
    const logout = new URL(response.headers.get('location') ?? '');
    expect(`${logout.origin}${logout.pathname}`).toBe(`${issuer}/logout`);
    expect(logout.searchParams.get('post_logout_redirect_uri')).toBe(`${app.url}/`);
    expect((await whoami(app, cookie)).body.user).toBeNull();
  });

  it('refuses a sign-out posted from another site', async () => {
    const { cookie } = await signIn(app);

    const response = await fetch(`${app.url}/auth/sign-out`, {
      method: 'POST',
      headers: { cookie, origin: 'https://another-site.example' },
      redirect: 'manual',
    });

    expect(response.status).toBe(403);
    expect((await whoami(app, cookie)).body.user).toEqual(user);
  });

  it('takes the callback address from the forwarded host behind a trusted proxy', async () => {
    const { authorizeUrl } = await startSignIn(app, {
      'x-forwarded-host': 'publish.example.com',
      'x-forwarded-proto': 'https',
    });

    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
      'https://publish.example.com/auth/callback',
    );
  });
});
