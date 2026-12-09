import { normalizeReturnTo } from '@fphd/auth';
import { readCookie } from '@fphd/auth/cookies';
import type { SessionUser } from '@fphd/auth/permissions';
import { identifyRequest, type LoggedUser, loggedUserFields } from '@fphd/express';
import type { Logger } from '@fphd/logger';
import express, { type Request, type Response, type Router } from 'express';
import * as oidc from 'openid-client';

import { clientAuthentication } from './client-auth.ts';
import { forwardedRequestIdHeaders } from './request-id-headers.ts';
import {
  newSessionSecrets,
  openSession,
  readSessionCookieValue,
  type SessionStore,
  sealSession,
  sessionCookieValue,
} from './session-store.ts';

/** The signed-in person, as internal-web's pages and checks see them. */
export interface WebSessionUser extends SessionUser {
  /** Their name, as Entra gives it. */
  readonly name: string;
  /** The roles internal-web's own registration gives them, from their ID token. */
  readonly webRoles: readonly string[];
  /** The names of their teams, by team id, as the API answered at sign-in or the last renewal. */
  readonly teamNames: Readonly<Record<string, string>>;
}

/** The tokens of a signed-in session, which never leave the server. */
interface SessionTokens {
  accessToken: string;
  refreshToken?: string | undefined;
  idToken?: string | undefined;
  /** When the access token expires, in milliseconds since the epoch. */
  expiresAt: number;
}

/** What a session holds, sealed with the key only its cookie has. */
interface SessionRecord {
  /** When the session began, in milliseconds since the epoch, for its absolute limit. */
  startedAt: number;
  /** A sign-in in progress: what the callback needs to check the response. */
  signIn?: { state: string; nonce: string; codeVerifier: string; returnTo: string };
  oid?: string;
  tokens?: SessionTokens;
  user?: WebSessionUser;
}

/** What a sign-in or a renewal gives the app, to ask the API who the person is. */
export interface SignedInTokens {
  accessToken: string;
  /** The ID token's claims, such as `oid`, `name` and the web app's `roles`. */
  claims: Readonly<Record<string, unknown>>;
  /** Headers for the app's call to its API, which carry the page request's id. */
  requestHeaders: Readonly<Record<string, string>>;
}

/** The app's answer: the person to let in, or a refusal, such as for someone without `Access`. */
export type SignInOutcome = { user: WebSessionUser } | { refused: true };

export interface OidcAuthOptions {
  issuer: string;
  clientId: string;
  /** A PEM holding the private key and certificate the app signs in to the issuer with. */
  clientCertificate?: string | undefined;
  /** The client secret, for testing only. A public client has no credential. */
  clientSecret?: string | undefined;
  /** The API's scopes to ask for, besides OpenID Connect's own. */
  apiScopes: readonly string[];
  store: SessionStore;
  cookieName: string;
  /** Whether the cookie is sent only over HTTPS, which is everywhere but this machine. */
  secure: boolean;
  /** How long a session lasts without a request. */
  idleSeconds: number;
  /** How long a session lasts at most, whatever its use. */
  maxSeconds: number;
  /** Whether a return address is one of the app's pages; anything else returns to the start. */
  isPagePath: (path: string) => boolean | Promise<boolean>;
  /** Asks the API who the person is, after sign-in and after each renewal. */
  onTokens: (tokens: SignedInTokens) => Promise<SignInOutcome>;
  /** Where a refused person is sent. */
  refusedPath: string;
  /** Where someone is sent when sign-in doesn't complete, such as after cancelling at the issuer. */
  failedPath: string;
  /** The time, which a test can fix. */
  clock?: () => number;
}

/** How long before an access token expires that it's renewed. */
const RENEW_WITHIN_MS = 5 * 60 * 1000;

/** How long a sign-in may take, from leaving for the issuer to coming back. */
const SIGN_IN_SECONDS = 10 * 60;

// Express types every local as `any`, so both ends of the keys we set go through this view.
function authLocals(response: Response): {
  webSession?: WebSessionUser;
  accessToken?: string;
  logger?: Logger;
} {
  return response.locals;
}

/** Who a signed-in person is in the log: their app user id and roles, never their name. */
function loggedUser(user: SessionUser): LoggedUser {
  return { id: user.sub, roles: user.roles };
}

/**
 * The request's logger, which the host puts on the response before this router runs. Without a
 * host, as in a test of the router alone, nothing is logged.
 */
function loggerOf(response: Response): Pick<Logger, 'error' | 'info' | 'warn'> {
  return authLocals(response).logger ?? { error: () => {}, info: () => {}, warn: () => {} };
}

function ownString(error: Error, key: string): string | undefined {
  const value: unknown = Object.hasOwn(error, key) ? Reflect.get(error, key) : undefined;
  return typeof value === 'string' ? value : undefined;
}

/**
 * A sign-in or renewal error, for the log, with only what says which failure it was: its name,
 * message and stack, and the OAuth error code, library code and HTTP status where it has them.
 * The issuer's error description and response body are left out, because Entra's can name the
 * person signing in.
 */
function signInFailure(error: unknown): unknown {
  if (!(error instanceof Error)) return error;

  const status: unknown = Object.hasOwn(error, 'status') ? Reflect.get(error, 'status') : undefined;
  const failure = Object.assign(new Error(error.message), {
    name: error.name,
    ...optionalField('code', ownString(error, 'code')),
    ...optionalField('error', ownString(error, 'error')),
    ...(typeof status === 'number' ? { status } : {}),
  });
  if (error.stack !== undefined) failure.stack = error.stack;

  return failure;
}

function optionalField<K extends string>(key: K, value: string | undefined) {
  return value === undefined ? {} : ({ [key]: value } as Record<K, string>);
}

/**
 * Puts who made the request on its line and on every line its loaders and actions write. It runs
 * once a request at most: the session middleware finds no signed-in person at the sign-in
 * callback, because starting a sign-in replaced the session cookie.
 */
function identify(request: Request, response: Response, user: SessionUser): void {
  identifyRequest(request, response, loggedUser(user));

  const { logger } = authLocals(response);
  if (logger !== undefined) {
    authLocals(response).logger = logger.child(loggedUserFields(loggedUser(user)));
  }
}

/** The signed-in person, as the auth middleware found them for this request. */
export function webSessionOf(response: Response): WebSessionUser | undefined {
  return authLocals(response).webSession;
}

/** The signed-in person's access token for the API, which only the server ever sees. */
export function accessTokenOf(response: Response): string | undefined {
  return authLocals(response).accessToken;
}

/** Whether the issuer refused a refresh token, as it does once the person's sessions are revoked. */
function refusedByIssuer(error: unknown): boolean {
  return error instanceof oidc.ResponseBodyError && error.error === 'invalid_grant';
}

/**
 * The address the browser used, from which the sign-in callback, the address sign-out returns to
 * and the sign-out origin check follow. Behind Front Door, the Host header is the container app's
 * own name, so this takes the host and protocol from the trusted proxies' X-Forwarded-* headers.
 */
function origin(request: Request): string {
  return `${request.protocol}://${request.host}`;
}

/**
 * Signs people in with OpenID Connect, as a confidential client or, locally, a public one, with
 * the authorisation code flow and PKCE. It keeps each session in the store, sealed with a key that
 * only the session's cookie holds, and renews the access token before it expires.
 */
export async function createOidcAuth(options: OidcAuthOptions): Promise<Router> {
  const {
    issuer,
    clientId,
    clientCertificate,
    clientSecret,
    apiScopes,
    store,
    cookieName,
    secure,
    idleSeconds,
    maxSeconds,
    isPagePath,
    onTokens,
    refusedPath,
    failedPath,
    clock = Date.now,
  } = options;
  const issuerUrl = new URL(issuer);
  const config = await oidc.discovery(
    issuerUrl,
    clientId,
    undefined,
    await clientAuthentication({ clientCertificate, clientSecret }),
    issuerUrl.protocol === 'http:' ? { execute: [oidc.allowInsecureRequests] } : undefined,
  );
  const scope = ['openid', 'profile', 'email', 'offline_access', ...apiScopes].join(' ');

  function cookieHeader(value: string, maxAge?: number): string {
    return [
      `${cookieName}=${value}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      ...(secure ? ['Secure'] : []),
      ...(maxAge === undefined ? [] : [`Max-Age=${maxAge}`]),
    ].join('; ');
  }

  async function save(secrets: { id: string; key: string }, record: SessionRecord, ttl: number) {
    await store.write(secrets.id, sealSession(record, secrets), ttl);
  }

  function remainingSeconds(record: SessionRecord): number {
    const left = Math.floor((record.startedAt + maxSeconds * 1000 - clock()) / 1000);
    return Math.min(idleSeconds, left);
  }

  function tokensFrom(
    response: oidc.TokenEndpointResponse,
    previous?: SessionTokens,
  ): SessionTokens {
    return {
      accessToken: response.access_token,
      refreshToken: response.refresh_token ?? previous?.refreshToken,
      idToken: response.id_token ?? previous?.idToken,
      expiresAt: clock() + (response.expires_in ?? 3600) * 1000,
    };
  }

  async function returnToFrom(value: unknown): Promise<string> {
    const returnTo = normalizeReturnTo(typeof value === 'string' ? value : undefined, '/');
    return (await isPagePath(returnTo)) ? returnTo : '/';
  }

  const router = express.Router();

  router.use(async (request, response, next) => {
    try {
      const secrets = readSessionCookieValue(readCookie(request.headers.cookie, cookieName));
      if (secrets === undefined) return next();

      const sealed = await store.read(secrets.id);
      const record =
        sealed === undefined
          ? undefined
          : (openSession(sealed, secrets) as SessionRecord | undefined);

      if (record?.user === undefined || record.tokens === undefined) return next();
      // Who the session was for before any renewal, for the lines about the renewal.
      const sessionUser = loggedUserFields(loggedUser(record.user));

      if (remainingSeconds(record) <= 0) {
        await store.delete(secrets.id);
        response.append('Set-Cookie', cookieHeader('', 0));
        return next();
      }

      if (record.tokens.expiresAt - clock() < RENEW_WITHIN_MS) {
        const renewed = await renew(record, forwardedRequestIdHeaders(request)).catch(
          (error: unknown) => {
            const refused = refusedByIssuer(error);
            // A refusal by the issuer is expected, such as for a revoked session. Anything else is
            // worth a warning.
            if (!refused) {
              loggerOf(response).warn(
                { err: signInFailure(error), ...sessionUser },
                'Session renewal failed',
              );
            }
            return refused ? 'refused' : 'failed';
          },
        );

        // A failure that may pass, such as Graph or the API being briefly unavailable, keeps the
        // session while its access token lasts, and the next request tries again. A refusal, or
        // a failure once the token has expired, ends it.
        const tokenLasts = record.tokens.expiresAt > clock();
        if (renewed === 'refused' || (renewed === 'failed' && !tokenLasts)) {
          loggerOf(response).info(sessionUser, 'Session ended at renewal');
          await store.delete(secrets.id);
          response.append('Set-Cookie', cookieHeader('', 0));
          return next();
        }

        if (renewed !== 'failed') {
          record.tokens = renewed.tokens;
          record.user = renewed.user;
        }
      }

      await save(secrets, record, remainingSeconds(record));
      authLocals(response).webSession = record.user;
      authLocals(response).accessToken = record.tokens.accessToken;
      identify(request, response, record.user);
      next();
    } catch (error) {
      next(error);
    }
  });

  /**
   * New tokens, and who the API now says the person is. `refused` when the API turns them away or
   * there's no refresh token to renew with. Throws for anything else that goes wrong.
   */
  async function renew(
    record: SessionRecord,
    requestHeaders: Readonly<Record<string, string>>,
  ): Promise<{ tokens: SessionTokens; user: WebSessionUser } | 'refused'> {
    if (record.tokens?.refreshToken === undefined) return 'refused';

    const response = await oidc.refreshTokenGrant(config, record.tokens.refreshToken, { scope });
    const tokens = tokensFrom(response, record.tokens);
    const outcome = await onTokens({
      accessToken: tokens.accessToken,
      claims: response.claims() ?? {},
      requestHeaders,
    });

    return 'user' in outcome ? { tokens, user: outcome.user } : 'refused';
  }

  router.get('/auth/sign-in', async (request, response, next) => {
    try {
      const secrets = newSessionSecrets();
      const codeVerifier = oidc.randomPKCECodeVerifier();
      const signIn = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        codeVerifier,
        returnTo: await returnToFrom(request.query.returnTo),
      };

      await save(secrets, { startedAt: clock(), signIn }, SIGN_IN_SECONDS);

      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: `${origin(request)}/auth/callback`,
        scope,
        code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
        code_challenge_method: 'S256',
        state: signIn.state,
        nonce: signIn.nonce,
      });

      response.setHeader('Set-Cookie', cookieHeader(sessionCookieValue(secrets), SIGN_IN_SECONDS));
      response.redirect(303, url.href);
    } catch (error) {
      next(error);
    }
  });

  router.get('/auth/callback', async (request, response, next) => {
    try {
      const secrets = readSessionCookieValue(readCookie(request.headers.cookie, cookieName));
      const sealed = secrets === undefined ? undefined : await store.read(secrets.id);
      const pending =
        secrets === undefined || sealed === undefined
          ? undefined
          : (openSession(sealed, secrets) as SessionRecord | undefined);

      if (secrets === undefined || pending?.signIn === undefined) {
        response.redirect(303, '/auth/sign-in');
        return;
      }

      // The sign-in session is done with, whatever happens next, so a new one replaces it.
      await store.delete(secrets.id);

      let tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers;
      try {
        tokens = await oidc.authorizationCodeGrant(
          config,
          new URL(request.originalUrl, origin(request)),
          {
            pkceCodeVerifier: pending.signIn.codeVerifier,
            expectedState: pending.signIn.state,
            expectedNonce: pending.signIn.nonce,
          },
        );
      } catch (error) {
        // This catches someone who cancels at the issuer, or who comes back with a stale or forged
        // answer.
        loggerOf(response).warn({ err: signInFailure(error) }, 'Sign-in failed');
        response.setHeader('Set-Cookie', cookieHeader('', 0));
        response.redirect(303, failedPath);
        return;
      }

      const claims: Readonly<Record<string, unknown>> = tokens.claims() ?? {};
      const outcome = await onTokens({
        accessToken: tokens.access_token,
        claims,
        requestHeaders: forwardedRequestIdHeaders(request),
      });

      if (!('user' in outcome)) {
        loggerOf(response).info('Sign-in refused');
        response.setHeader('Set-Cookie', cookieHeader('', 0));
        response.redirect(303, refusedPath);
        return;
      }

      const signedIn = newSessionSecrets();
      const oid = typeof claims.oid === 'string' ? claims.oid : outcome.user.sub;
      const record: SessionRecord = {
        startedAt: clock(),
        oid,
        tokens: tokensFrom(tokens),
        user: outcome.user,
      };

      await save(signedIn, record, remainingSeconds(record));
      identify(request, response, outcome.user);
      loggerOf(response).info('Signed in');

      response.setHeader('Set-Cookie', cookieHeader(sessionCookieValue(signedIn)));
      response.redirect(303, pending.signIn.returnTo);
    } catch (error) {
      // The API or Graph can fail while the app finds out who the person is. The web host has no
      // error handler that logs, so this logs the failure under the request id.
      loggerOf(response).error({ err: signInFailure(error) }, 'Sign-in failed');
      next(error);
    }
  });

  router.post('/auth/sign-out', async (request, response, next) => {
    try {
      // A form on another site mustn't be able to sign someone out.
      if (request.get('origin') !== origin(request)) {
        response.status(403).send('Sign-out must come from this site.');
        return;
      }

      const secrets = readSessionCookieValue(readCookie(request.headers.cookie, cookieName));
      const sealed = secrets === undefined ? undefined : await store.read(secrets.id);
      const record =
        secrets === undefined || sealed === undefined
          ? undefined
          : (openSession(sealed, secrets) as SessionRecord | undefined);

      if (secrets !== undefined) await store.delete(secrets.id);
      // The middleware above has already named the person, if their session was still live.
      loggerOf(response).info('Signed out');

      response.setHeader('Set-Cookie', cookieHeader('', 0));
      response.redirect(
        303,
        oidc.buildEndSessionUrl(config, {
          post_logout_redirect_uri: `${origin(request)}/`,
          ...(record?.tokens?.idToken === undefined
            ? {}
            : { id_token_hint: record.tokens.idToken }),
        }).href,
      );
    } catch (error) {
      next(error);
    }
  });

  return router;
}
