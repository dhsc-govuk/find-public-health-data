import { type BasicAuthCredentials, basicAuth, createBaseApp, requestLogging } from '@fphd/express';
import type { Logger } from '@fphd/logger';
import compression from 'compression';
import type { Express } from 'express';
import { json } from 'express';

import { refusalLogging } from './refusal-logging.ts';

/** A route whose JSON body may be larger than the default 100 kB, and the size it may reach. */
export interface BodyLimit {
  /** The route's path, as Express matches it, such as `/api/things/:id/notes`. */
  path: string;
  /** body-parser's limit, such as `'1mb'`. */
  limit: string;
}

export function createApiApp({
  basicAuth: credentials,
  logger,
  serviceName,
  bodyLimits = [],
  cacheControl,
  compress = false,
  revisionHeader,
}: {
  /** Puts everything but the probes behind HTTP basic auth; off when undefined. */
  basicAuth?: BasicAuthCredentials | undefined;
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
  if (compress) {
    // The middleware adds Accept-Encoding to Vary only on a response it might compress, and a 304
    // has no body for it to look at. A 304 must name the same Vary as the 200 it stands for, so
    // every response says it varies by Accept-Encoding.
    app.use((_request, response, next) => {
      response.vary('Accept-Encoding');
      next();
    });
    app.use(compression());
  }

  // Ahead of every route, so a miss is logged as well as a hit. The probes sit on the base app
  // above and never reach it. The id a web app forwarded is kept, so both logs share it.
  app.use(requestLogging(logger, { servesWebApps: true }));
  // Before the routes and the fallback handlers, so every refusal names its error code.
  app.use(refusalLogging());
  // After the request logging, so a refused request is logged too. The probes stay open.
  if (credentials !== undefined) app.use(basicAuth(credentials));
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
