import { addFallbackHandlers, createApiApp } from '@fphd/api-server';
import type { Repositories } from '@fphd/db';
import type { Logger } from '@fphd/logger';
import { publicApiRoutes } from '@fphd/public-api-features';

export interface AppDependencies {
  logger: Logger;
  repositories: Repositories;
  /** Whether to compress responses for clients that accept it. */
  compress?: boolean;
  /** The commit to send in every response's `X-Revision` header; none is sent without it. */
  revisionHeader?: string | undefined;
}

export function createApp({ logger, repositories, compress, revisionHeader }: AppDependencies) {
  // Nothing in front may keep a copy: a newly published indicator must show on the next request.
  const app = createApiApp({
    logger,
    serviceName: 'public-api',
    cacheControl: 'no-store',
    compress,
    revisionHeader,
  });

  app.use(publicApiRoutes(repositories));

  addFallbackHandlers(app);
  return app;
}
