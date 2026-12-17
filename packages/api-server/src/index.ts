import {
  type CheckDependenciesOptions,
  checkDependencies,
  createBaseApp,
  type Dependency,
  requestId,
  requestLogging,
  type StartServerOptions,
  serverLogging,
  startServer,
} from '@fphd/express';
import type { Logger } from '@fphd/logger';
import compression from 'compression';
import type { ErrorRequestHandler, Express, Request, Response } from 'express';
import { json } from 'express';

import { requireApiSession } from './bearer.ts';
import { refusalLogging } from './refusal-logging.ts';

export {
  ACCESS_AS_USER,
  type ApiSession,
  type BearerAuthenticatorOptions,
  createBearerAuthenticator,
  DIRECTORY_REPORT,
  discoverSigningKeys,
  InvalidCredentialsError,
  type RequestAuthenticator,
  requireApiSession,
  requireIdentity,
  requireUser,
  requireVerifiedIdentity,
} from './bearer.ts';
export { type LoggedRefusal, refusalLogging, refusalOf } from './refusal-logging.ts';

/** A route whose JSON body may be larger than the default 100 kB, and the size it may reach. */
export interface BodyLimit {
  /** The route's path, as Express matches it, such as `/api/things/:id/notes`. */
  path: string;
  /** body-parser's limit, such as `'1mb'`. */
  limit: string;
}

export function createApiApp({
  logger,
  serviceName,
  bodyLimits = [],
  cacheControl,
  compress = false,
  revisionHeader,
}: {
  logger: Logger;
  serviceName: string;
  /** The routes that raise their own body limit; every other route keeps the default. */
  bodyLimits?: readonly BodyLimit[];
  /** The `Cache-Control` header on every response but the probes; none is sent without it. */
  cacheControl?: string;
  /**
   * Whether to compress responses, with Brotli or gzip, for clients that accept them. The probes
   * are never compressed.
   */
  compress?: boolean | undefined;
  /** The commit to send in every response's `X-Revision` header; none is sent without it. */
  revisionHeader?: string | undefined;
}): Express {
  const app = createBaseApp({ serviceName, revisionHeader });

  if (cacheControl !== undefined) {
    app.use((_request, response, next) => {
      response.setHeader('Cache-Control', cacheControl);
      next();
    });
  }

  // Ahead of every route, so streamed responses are compressed as they are written. The
  // middleware's defaults apply: Brotli at quality 4, otherwise gzip, and no compression for a
  // response under 1 KB whose length is known before it is sent.
  if (compress) app.use(compression());

  // Ahead of every route, so a miss is logged as well as a hit. The probes sit on the base app
  // above and never reach it. The id a web app forwarded is kept, so both logs share it.
  app.use(requestLogging(logger, { servesWebApps: true }));
  // Before the routes and the fallback handlers, so every refusal names its error code.
  app.use(refusalLogging());
  // A route's own parser reads its body first, and the default parser skips a body already read.
  for (const { path, limit } of bodyLimits) app.use(path, json({ limit }));
  app.use(json());

  app.get('/api', (_request, response) => {
    response.status(200).json({
      service: 'find-public-health-data',
      audience: 'public',
    });
  });

  return app;
}

// body-parser's error types for a body it refused before any route saw it.
const bodyErrors = new Map([
  ['entity.parse.failed', { status: 400, error: 'invalid_json' }],
  ['entity.too.large', { status: 413, error: 'payload_too_large' }],
]);

// body-parser sets the status with the type, so an error carrying only the type is not one of its own.
function bodyErrorOf(error: unknown): { status: number; error: string } | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if (!('type' in error) || typeof error.type !== 'string') return undefined;

  const bodyError = bodyErrors.get(error.type);

  return 'status' in error && error.status === bodyError?.status ? bodyError : undefined;
}

const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const bodyError = bodyErrorOf(error);

  if (bodyError !== undefined) {
    response.status(bodyError.status).json({ error: bodyError.error });
    return;
  }

  // pino-http attaches `res.err` to the request line, so the failure joins on `req.id`.
  response.err = error instanceof Error ? error : new Error(String(error));
  response.status(500).json({ error: 'internal_error' });
};

/** Last in the chain: a miss is a JSON 404, and a thrown error a JSON 500 the request line logs. */
export function addFallbackHandlers(app: Express) {
  app.use((_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });

  app.use(handleError);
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

// Re-exported so an API app has one import source, but not wrapped: nothing about starting a
// server is API-specific, and a `startApiServer` that only forwarded would imply otherwise.
export {
  type CheckDependenciesOptions,
  checkDependencies,
  type Dependency,
  type StartServerOptions,
  serverLogging,
  startServer,
};
