import { createHash, randomBytes } from 'node:crypto';

import {
  FAKE_ROLE_GROUP_IDS,
  type FakeUser,
  TEAM_GROUP_IDS,
  TEAM_IDS,
  TEAMS,
  TEST_PUBLISHERS_GROUP_ID,
} from '@fphd/auth';
import express, { type Express, type Request, type Response } from 'express';
import { exportJWK, generateKeyPair, type JWK, SignJWT } from 'jose';

export interface MockOidcOptions {
  /** The issuer, as both the browser and the apps reach it, such as `http://localhost:8080/fphd`. */
  issuer: string;
  /** The web app's client ID, the only client the mock signs in. */
  clientId: string;
  /** The API's client ID, which its access tokens are addressed to. */
  apiAudience: string;
  /** How long access and ID tokens last, short in tests that need to see a renewal. */
  tokenSeconds: number;
  users: readonly FakeUser[];
}

interface Grant {
  user: FakeUser;
  scopes: readonly string[];
}

interface PendingCode extends Grant {
  redirectUri: string;
  codeChallenge: string;
  nonce: string | undefined;
  expiresAt: number;
}

/** Each fixed team's group id, by the team's own id. */
const GROUP_ID_OF_TEAM: Readonly<Record<string, string>> = {
  [TEAM_IDS.teamA]: TEAM_GROUP_IDS.teamA,
  [TEAM_IDS.teamB]: TEAM_GROUP_IDS.teamB,
  [TEAM_IDS.teamC]: TEAM_GROUP_IDS.teamC,
};

/**
 * The groups Entra would list in a fake user's `groups` claim: their role groups, their teams,
 * and Test publishers, the role group the teams sit in, which a team's members are direct
 * members of too.
 */
export function groupsOf(user: FakeUser): string[] {
  const teams = user.teamIds.flatMap((teamId) => GROUP_ID_OF_TEAM[teamId] ?? []);
  return [
    ...user.groups.map((group) => FAKE_ROLE_GROUP_IDS[group]),
    ...(teams.length > 0 ? [TEST_PUBLISHERS_GROUP_ID] : []),
    ...teams,
  ];
}

/** The API scopes asked for, without any `api://<client-id>/` prefix, as Entra puts them in `scp`. */
function apiScopes(scope: string): string[] {
  const openIdScopes = new Set(['openid', 'profile', 'email', 'offline_access']);
  return scope
    .split(' ')
    .filter((value) => value !== '' && !openIdScopes.has(value))
    .map((value) => value.slice(value.lastIndexOf('/') + 1));
}

/** A fake user's role groups and teams, such as `data-publisher in Team A`, for the sign-in page. */
function describe(user: FakeUser): string {
  const teams = TEAMS.filter(({ id }) => user.teamIds.includes(id)).map(({ name }) => name);
  return `${user.groups.join(', ')}${teams.length > 0 ? ` in ${teams.join(' and ')}` : ''}`;
}

function html(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function field(request: Request, name: string): string | undefined {
  const value = request.method === 'GET' ? request.query[name] : request.body?.[name];
  return typeof value === 'string' ? value : undefined;
}

/**
 * A small OpenID Connect provider for local development and tests, standing in for Entra. It
 * signs in the fake users, chosen from a list, with the authorisation code flow and PKCE, and
 * issues tokens carrying the claims Entra's do: `oid`, `name`, `roles`, `groups` and `scp`.
 */
export async function createMockOidcProvider({
  issuer,
  clientId,
  apiAudience,
  tokenSeconds,
  users,
}: MockOidcOptions): Promise<Express> {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  // A new key ID each start, so that an app still holding the last run's keys fetches the new one.
  const kid = randomBytes(8).toString('hex');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' };
  const codes = new Map<string, PendingCode>();
  const refreshTokens = new Map<string, Grant>();
  // The origins the mock has sent a sign-in callback to. Sign-out returns only to one of these,
  // as Entra returns only to a registered address.
  const appOrigins = new Set<string>();
  const basePath = new URL(issuer).pathname.replace(/\/$/, '');

  async function sign(claims: Record<string, unknown>, audience: string): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid, typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(`${tokenSeconds}s`)
      .sign(privateKey);
  }

  async function tokens({ user, scopes }: Grant, nonce?: string) {
    const refreshToken = randomBytes(32).toString('base64url');
    refreshTokens.set(refreshToken, { user, scopes });

    return {
      token_type: 'Bearer',
      expires_in: tokenSeconds,
      scope: ['openid', 'profile', 'email', 'offline_access', ...scopes].join(' '),
      refresh_token: refreshToken,
      access_token: await sign(
        {
          sub: user.oid,
          oid: user.oid,
          name: user.name,
          roles: user.roles,
          groups: groupsOf(user),
          scp: scopes.join(' '),
          azp: clientId,
          ver: '2.0',
        },
        apiAudience,
      ),
      id_token: await sign(
        {
          sub: user.oid,
          oid: user.oid,
          name: user.name,
          roles: user.webRoles,
          groups: groupsOf(user),
          ...(nonce === undefined ? {} : { nonce }),
        },
        clientId,
      ),
    };
  }

  const app = express();
  const router = express.Router();
  router.use(express.urlencoded({ extended: false }));

  router.get('/.well-known/openid-configuration', (_request, response) => {
    response.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/jwks`,
      end_session_endpoint: `${issuer}/logout`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
    });
  });

  router.get('/jwks', (_request, response) => {
    response.json({ keys: [jwk] });
  });

  function refuse(response: Response, message: string) {
    response.status(400).type('text/plain').send(message);
  }

  router.get('/authorize', (request, response) => {
    if (field(request, 'client_id') !== clientId) return refuse(response, 'Unknown client_id');
    if (field(request, 'response_type') !== 'code') return refuse(response, 'Only the code flow');
    if (field(request, 'code_challenge_method') !== 'S256') return refuse(response, 'PKCE needed');

    const carried = ['client_id', 'redirect_uri', 'scope', 'state', 'nonce', 'code_challenge']
      .map((name) => [name, field(request, name)] as const)
      .filter((entry): entry is readonly [string, string] => entry[1] !== undefined)
      .map(([name, value]) => `<input type="hidden" name="${name}" value="${html(value)}">`)
      .join('');
    const buttons = users
      .map(
        (user) =>
          `<li><button name="user" value="${html(user.oid)}">${html(user.name)}</button> ` +
          `<span>${html(describe(user))}</span></li>`,
      )
      .join('');

    response
      .type('html')
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mock sign-in</title></head>` +
          `<body><h1>Mock sign-in</h1><p>Choose a fake user. No password is needed.</p>` +
          `<form method="post" action="${html(basePath)}/authorize">${carried}<ul>${buttons}</ul>` +
          `<p><button name="cancel" value="yes">Cancel</button></p></form>` +
          `</body></html>`,
      );
  });

  router.post('/authorize', (request, response) => {
    const user = users.find(({ oid }) => oid === field(request, 'user'));
    const redirectUri = field(request, 'redirect_uri');
    const codeChallenge = field(request, 'code_challenge');
    const state = field(request, 'state');

    // Cancelling answers as Entra does when someone cancels sign-in.
    if (field(request, 'cancel') !== undefined && redirectUri !== undefined) {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      target.searchParams.set('error_description', 'The user cancelled signing in.');
      if (state !== undefined) target.searchParams.set('state', state);
      return response.redirect(303, target.href);
    }

    if (user === undefined) return refuse(response, 'Unknown user');
    if (redirectUri === undefined || codeChallenge === undefined)
      return refuse(response, 'Bad request');

    const code = randomBytes(32).toString('base64url');
    codes.set(code, {
      user,
      scopes: apiScopes(field(request, 'scope') ?? ''),
      redirectUri,
      codeChallenge,
      nonce: field(request, 'nonce'),
      expiresAt: Date.now() + 60_000,
    });

    const target = new URL(redirectUri);
    appOrigins.add(target.origin);
    target.searchParams.set('code', code);
    if (state !== undefined) target.searchParams.set('state', state);
    target.searchParams.set('iss', issuer);
    response.redirect(303, target.href);
  });

  router.post('/token', async (request, response) => {
    if (field(request, 'client_id') !== clientId) {
      return response.status(401).json({ error: 'invalid_client' });
    }

    if (field(request, 'grant_type') === 'authorization_code') {
      const code = field(request, 'code') ?? '';
      const pending = codes.get(code);
      codes.delete(code);
      const verifier = field(request, 'code_verifier') ?? '';
      const challenge = createHash('sha256').update(verifier).digest('base64url');

      if (
        pending === undefined ||
        pending.expiresAt < Date.now() ||
        pending.redirectUri !== field(request, 'redirect_uri') ||
        pending.codeChallenge !== challenge
      ) {
        return response.status(400).json({ error: 'invalid_grant' });
      }

      return response.json(await tokens(pending, pending.nonce));
    }

    if (field(request, 'grant_type') === 'refresh_token') {
      const refreshToken = field(request, 'refresh_token') ?? '';
      // Kept, as Entra keeps it, so that two requests renewing at once both succeed.
      const grant = refreshTokens.get(refreshToken);

      if (grant === undefined) return response.status(400).json({ error: 'invalid_grant' });

      return response.json(await tokens(grant));
    }

    return response.status(400).json({ error: 'unsupported_grant_type' });
  });

  router.get('/logout', (request, response) => {
    const back = field(request, 'post_logout_redirect_uri');
    const appOrigin = [...appOrigins].find((origin) => back === `${origin}/`);
    if (appOrigin !== undefined) return response.redirect(303, `${appOrigin}/`);
    return response.type('text/plain').send('Signed out of the mock.');
  });

  app.use(basePath, router);
  return app;
}
