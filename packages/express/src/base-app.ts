import express, { type Express } from 'express';

import { universalSecurityHeaders } from './security-headers.ts';

/** Names the build that answered, on the environments that send it. */
export const REVISION_HEADER = 'X-Revision';

/** Base app for every server: shared configuration and routes go here. */
export function createBaseApp({
  serviceName,
  isLive = () => true,
  revisionHeader,
}: {
  serviceName: string;
  /**
   * Called on each `/livez` request. Returning false makes `/livez` answer 503 with the status
   * 'stalled', which asks the platform to restart the process. The internal worker uses this to
   * report that its sweep loop has hung.
   */
  isLive?: () => boolean;
  /**
   * The commit to send in the `X-Revision` header of every response, the probes included, so
   * anyone can see which build answered. No header is sent when it is undefined.
   */
  revisionHeader?: string | undefined;
}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(universalSecurityHeaders());
  if (revisionHeader !== undefined) {
    app.use((_request, response, next) => {
      response.setHeader(REVISION_HEADER, revisionHeader);
      next();
    });
  }

  // Stays 200 while draining: the process is alive, and failing this asks for a restart.
  app.get('/livez', (_request, response) => {
    const live = isLive();
    response
      .status(live ? 200 : 503)
      .json({ status: live ? 'ok' : 'stalled', service: serviceName });
  });

  // Off `app.locals` so the drain can flip it without a capability threaded through every app
  // factory.
  app.get('/readyz', (request, response) => {
    const draining = request.app.locals.draining === true;
    response
      .status(draining ? 503 : 200)
      .json({ status: draining ? 'draining' : 'ok', service: serviceName });
  });

  return app;
}
