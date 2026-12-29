import { type EntraIdentity, identityFromClaims, UnusableClaimsError } from '@fphd/auth/claims';
import { identifyRequest, requestId } from '@fphd/express';
import type { Request, RequestHandler, Response } from 'express';
import { createRemoteJWKSet, errors, type JWTVerifyGetKey, jwtVerify } from 'jose';

/** Who a request is acting as, for a handler that writes rows carrying the actor. */
export interface ApiSession {
  roles: readonly string[];
  /** The `app_user` id of the person signed in. */
  sub: string;
  /** The ids of FPHD's teams they're in. */
  teams: readonly string[];
}

/** The scope a client needs to act for the user on the API's ordinary routes. */
export const ACCESS_AS_USER = 'access_as_user';

/** The scope a client needs to tell the API what Entra says about the user and their teams. */
export const DIRECTORY_REPORT = 'Directory.Report';

/** A request's credentials were present but couldn't be accepted. */
export class InvalidCredentialsError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'InvalidCredentialsError';
  }
}

/** How an API finds out who is calling it. */
export interface RequestAuthenticator {
  /**
   * The caller's identity, verified, or undefined when the request carries no credentials.
   * Throws `InvalidCredentialsError` for credentials it can't accept.
   */
  identify(request: Request): Promise<EntraIdentity | undefined>;
  /** FPHD's user for a verified identity, or undefined when FPHD doesn't know them yet. */
  resolve(identity: EntraIdentity): Promise<ApiSession | undefined>;
}

export interface BearerAuthenticatorOptions {
  /** The issuer the tokens must name. */
  issuer: string;
  /** The API's own client ID, which the tokens must be addressed to. */
  audience: string;
  /** The issuer's signing keys, such as `createRemoteJWKSet` gives. */
  keys: JWTVerifyGetKey;
  resolve: RequestAuthenticator['resolve'];
  /** Told of each role a token carries that the code doesn't know. */
  onUnknownRole?: (role: string) => void;
  /** The time the tokens are checked against; the clock, unless a test fixes it. */
  currentDate?: () => Date;
}

/** Checks OAuth 2.0 bearer tokens, signed JSON Web Tokens from Entra or the mock OIDC server. */
export function createBearerAuthenticator({
  issuer,
  audience,
  keys,
  resolve,
  onUnknownRole,
  currentDate,
}: BearerAuthenticatorOptions): RequestAuthenticator {
  return {
    async identify(request) {
      const header = request.headers.authorization;
      if (header === undefined) return undefined;

      const token = /^Bearer +(\S+)$/i.exec(header)?.[1];
      if (token === undefined)
        throw new InvalidCredentialsError('The Authorization header is not a bearer token');

      try {
        const { payload } = await jwtVerify(token, keys, {
          issuer,
          audience,
          algorithms: ['RS256'],
          requiredClaims: ['exp'],
          ...(currentDate === undefined ? {} : { currentDate: currentDate() }),
        });

        return identityFromClaims(payload, onUnknownRole);
      } catch (error) {
        if (error instanceof errors.JOSEError || error instanceof UnusableClaimsError) {
          throw new InvalidCredentialsError(error.message, { cause: error });
        }
        throw error;
      }
    },
    resolve,
  };
}

/**
 * The issuer's signing keys, found through its OpenID Connect discovery document. The key set
 * fetches the keys when first asked, caches them, and fetches them again for a key it hasn't seen.
 */
export async function discoverSigningKeys(issuer: string): Promise<JWTVerifyGetKey> {
  const response = await fetch(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`);

  if (!response.ok) {
    throw new Error(`The issuer's discovery document answered ${response.status}`);
  }

  const { jwks_uri: jwksUri } = (await response.json()) as { jwks_uri?: unknown };

  if (typeof jwksUri !== 'string') {
    throw new Error("The issuer's discovery document has no jwks_uri");
  }

  return createRemoteJWKSet(new URL(jwksUri));
}

// Express types every local as `any`, so both ends of the keys we set go through this view.
function authLocals(response: Response): { apiSession?: ApiSession; identity?: EntraIdentity } {
  return response.locals;
}

/** The session a guard verified; only a handler mounted behind one can ask for it. */
export function requireApiSession(response: Response): ApiSession {
  const session = authLocals(response).apiSession;

  if (session === undefined) {
    throw new Error('requireApiSession called outside a guarded route');
  }

  return session;
}

/** The identity a guard verified; only a handler mounted behind one can ask for it. */
export function requireVerifiedIdentity(response: Response): EntraIdentity {
  const identity = authLocals(response).identity;

  if (identity === undefined) {
    throw new Error('requireVerifiedIdentity called outside a guarded route');
  }

  return identity;
}

async function verified(
  authenticator: RequestAuthenticator,
  request: Request,
  response: Response,
  scope: string,
): Promise<EntraIdentity | undefined> {
  let identity: EntraIdentity | undefined;

  try {
    identity = await authenticator.identify(request);
  } catch (error) {
    if (!(error instanceof InvalidCredentialsError)) throw error;
    response.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
    response.status(401).json({ error: 'invalid_token' });
    return undefined;
  }

  if (identity === undefined) {
    response.setHeader('WWW-Authenticate', 'Bearer');
    response.status(401).json({ error: 'authentication_required' });
    return undefined;
  }

  if (!identity.scopes.includes(scope) || !identity.roles.includes('Access')) {
    response.status(403).json({ error: 'forbidden' });
    return undefined;
  }

  return identity;
}

/**
 * Admits a caller with a valid token, the API's `Access` role and the route's scope, whom FPHD
 * knows and whom `allows` admits, such as a check from `@fphd/auth/permissions`.
 */
export function requireUser(
  authenticator: RequestAuthenticator,
  allows: (session: ApiSession) => boolean,
  scope: string = ACCESS_AS_USER,
): RequestHandler {
  return async (request, response, next) => {
    const identity = await verified(authenticator, request, response, scope);
    if (identity === undefined) return;

    const session = await authenticator.resolve(identity);

    if (session === undefined) {
      response.status(403).json({ error: 'unknown_user' });
      return;
    }

    // Before the permission check, so a refusal's line says whom it refused.
    identifyRequest(request, response, { id: session.sub, roles: session.roles });

    if (!allows(session)) {
      response.status(403).json({ error: 'forbidden' });
      return;
    }

    authLocals(response).apiSession = session;
    authLocals(response).identity = identity;

    next();
  };
}

/**
 * Admits a caller with a valid token, the API's `Access` role and the route's scope, whether or
 * not FPHD knows them yet, for the route that records who they are.
 */
export function requireIdentity(
  authenticator: RequestAuthenticator,
  scope: string,
): RequestHandler {
  return async (request, response, next) => {
    const identity = await verified(authenticator, request, response, scope);
    if (identity === undefined) return;

    authLocals(response).identity = identity;

    next();
  };
}

/**
 * Admits a caller whose token also carries `scope`. It goes after the route's guard, for a route
 * that needs a scope besides the guard's own.
 */
export function requireScope(scope: string): RequestHandler {
  return (_request, response, next) => {
    if (!requireVerifiedIdentity(response).scopes.includes(scope)) {
      response.status(403).json({ error: 'forbidden' });
      return;
    }

    next();
  };
}

/** Who makes a change, and the request it came in, as the audit log records them. */
export interface ApiActor {
  userId: string;
  requestId: string | null;
}

/** The signed-in user and the request id, for a handler whose write records its actor. */
export function requireApiActor(request: Request, response: Response): ApiActor {
  return { userId: requireApiSession(response).sub, requestId: requestId(request) ?? null };
}
