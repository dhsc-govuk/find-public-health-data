import { createBaseApp, requestLogging } from '@fphd/express';
import type { Logger } from '@fphd/logger';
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
  logger,
  serviceName,
  bodyLimits = [],
  cacheControl,
  revisionHeader,
}: {
  logger: Logger;
  serviceName: string;
  /** The routes that raise their own body limit; every other route keeps the default. */
  bodyLimits?: readonly BodyLimit[];
  /** The `Cache-Control` header on every response but the probes; none is sent without it. */
  cacheControl?: string;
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
