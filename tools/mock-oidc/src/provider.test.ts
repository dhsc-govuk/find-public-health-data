import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  FAKE_ROLE_GROUP_IDS,
  fakeUsers,
  TEAM_GROUP_IDS,
  TEST_PUBLISHERS_GROUP_ID,
} from '@fphd/auth';
import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import * as oidc from 'openid-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createMockOidcProvider, groupsOf } from './provider.ts';

const clientId = 'web-client';
const apiAudience = 'api-client';
const redirectUri = 'http://localhost/auth/callback';
const publisher = fakeUsers.find(
  (user) => user.groups.includes('data-publisher') && user.teamIds.length > 0,
);

let server: Server;
let issuer: string;

beforeAll(async () => {
  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/fphd`;
  const app = await createMockOidcProvider({
    issuer,
    clientId,
    apiAudience,
    tokenSeconds: 300,
    users: fakeUsers,
  });
  server.on('request', app);
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

/** Signs a fake user in as internal-web does, choosing them on the mock's sign-in page. */
async function signIn(oid: string) {
  const config = await oidc.discovery(new URL(issuer), clientId, undefined, oidc.None(), {
    execute: [oidc.allowInsecureRequests],
  });
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const authorizeUrl = oidc.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: `openid profile offline_access api://${apiAudience}/access_as_user`,
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    state,
    nonce,
  });

  const page = await fetch(authorizeUrl);
  expect(page.status).toBe(200);
  const form = new URLSearchParams(authorizeUrl.searchParams);
  form.set('user', oid);
  const chosen = await fetch(`${issuer}/authorize`, {
    method: 'POST',
    body: form,
    redirect: 'manual',
  });
  const callback = new URL(chosen.headers.get('location') ?? '');

  const tokens = await oidc.authorizationCodeGrant(config, callback, {
    pkceCodeVerifier: verifier,
    expectedState: state,
    expectedNonce: nonce,
  });
  return { config, tokens };
}

describe('the mock OIDC provider', () => {
  it('signs a fake user in with openid-client and issues an ID token for the web app', async () => {
    if (publisher === undefined) throw new Error('No fake publisher with a team');
    const { tokens } = await signIn(publisher.oid);

    expect(tokens.claims()).toMatchObject({
      iss: issuer,
      aud: clientId,
      oid: publisher.oid,
      name: publisher.name,
      roles: publisher.webRoles,
    });
  });

  it('issues an access token for the API, carrying API roles, groups and scopes', async () => {
    if (publisher === undefined) throw new Error('No fake publisher with a team');
    const { tokens } = await signIn(publisher.oid);
    const keys = createRemoteJWKSet(new URL(`${issuer}/jwks`));
    const { payload } = await jwtVerify(tokens.access_token, keys, {
      issuer,
      audience: apiAudience,
    });

    expect(payload).toMatchObject({
      oid: publisher.oid,
      roles: publisher.roles,
      groups: groupsOf(publisher),
      scp: 'access_as_user',
      azp: clientId,
    });
  });

  it('renews tokens with a refresh token, which it accepts more than once, as Entra does', async () => {
    if (publisher === undefined) throw new Error('No fake publisher with a team');
    const { config, tokens } = await signIn(publisher.oid);
    const refreshToken = tokens.refresh_token ?? '';
    const renewed = await oidc.refreshTokenGrant(config, refreshToken);

    expect(decodeJwt(renewed.access_token)).toMatchObject({
      oid: publisher.oid,
      scp: 'access_as_user',
    });
    await expect(oidc.refreshTokenGrant(config, refreshToken)).resolves.toBeDefined();
  });

  it('refuses a code exchanged without the matching PKCE verifier', async () => {
    const config = await oidc.discovery(new URL(issuer), clientId, undefined, oidc.None(), {
      execute: [oidc.allowInsecureRequests],
    });
    const challenge = await oidc.calculatePKCECodeChallenge(oidc.randomPKCECodeVerifier());
    const form = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'openid',
      code_challenge: challenge,
      user: fakeUsers[0]?.oid ?? '',
    });
    const chosen = await fetch(`${issuer}/authorize`, {
      method: 'POST',
      body: form,
      redirect: 'manual',
    });
    const callback = new URL(chosen.headers.get('location') ?? '');

    await expect(
      oidc.authorizationCodeGrant(config, callback, {
        pkceCodeVerifier: oidc.randomPKCECodeVerifier(),
        idTokenExpected: true,
      }),
    ).rejects.toThrow();
  });
});

describe('cancelling', () => {
  it('sends the browser back with access_denied, as Entra does', async () => {
    const form = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state: 'the-state',
      code_challenge: 'unused',
      cancel: 'yes',
    });
    const response = await fetch(`${issuer}/authorize`, {
      method: 'POST',
      body: form,
      redirect: 'manual',
    });
    const target = new URL(response.headers.get('location') ?? '');

    expect(target.searchParams.get('error')).toBe('access_denied');
    expect(target.searchParams.get('state')).toBe('the-state');
    expect(target.searchParams.has('code')).toBe(false);
  });
});

describe('signing out', () => {
  it('returns to the start page of an app it has signed someone in to', async () => {
    if (publisher === undefined) throw new Error('No fake publisher with a team');
    await signIn(publisher.oid);
    const back = encodeURIComponent('http://localhost/');
    const response = await fetch(`${issuer}/logout?post_logout_redirect_uri=${back}`, {
      redirect: 'manual',
    });

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('http://localhost/');
  });

  it('refuses to send the browser anywhere else', async () => {
    const back = encodeURIComponent('https://example.com/');
    const response = await fetch(`${issuer}/logout?post_logout_redirect_uri=${back}`, {
      redirect: 'manual',
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Signed out of the mock.');
  });
});

describe('groupsOf', () => {
  it('lists the role groups, Test publishers and the teams of a team member', () => {
    if (publisher === undefined) throw new Error('No fake publisher with a team');

    expect(groupsOf(publisher)).toEqual(
      expect.arrayContaining([
        FAKE_ROLE_GROUP_IDS['data-publisher'],
        TEST_PUBLISHERS_GROUP_ID,
        expect.toBeOneOf(Object.values(TEAM_GROUP_IDS)),
      ]),
    );
  });
});
