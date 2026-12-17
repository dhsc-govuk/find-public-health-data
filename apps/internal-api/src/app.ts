import { addFallbackHandlers, createApiApp, type RequestAuthenticator } from '@fphd/api-server';
import type { Repositories } from '@fphd/db';
import {
  INTERNAL_API_BODY_LIMITS,
  type InternalRepositories,
  internalApiRoutes,
  type SignInsOptions,
} from '@fphd/internal-api-features';
import type { BlobStorage } from '@fphd/internal-storage';
import type { Logger } from '@fphd/logger';
import { publicApiRoutes } from '@fphd/public-api-features';

export interface AppDependencies {
  logger: Logger;
  repositories: Repositories;
  internalRepositories: InternalRepositories;
  session: RequestAuthenticator;
  signIns: SignInsOptions;
  storage: BlobStorage;
  /** Whether to compress responses for clients that accept it. */
  compress?: boolean;
  /** The commit to send in every response's `X-Revision` header; none is sent without it. */
  revisionHeader?: string | undefined;
}

export function createApp({
  logger,
  repositories,
  internalRepositories,
  session,
  signIns,
  storage,
  compress,
  revisionHeader,
}: AppDependencies) {
  const app = createApiApp({
    logger,
    serviceName: 'internal-api',
    bodyLimits: INTERNAL_API_BODY_LIMITS,
    compress,
    revisionHeader,
  });

  app.use(publicApiRoutes(repositories));

  app.use(
    internalApiRoutes({
      repositories: internalRepositories,
      session,
      storage,
      publicRoutes: publicApiRoutes,
      signIns,
    }),
  );

  addFallbackHandlers(app);
  return app;
}
