import type { Repositories } from '@fphd/db';
import { Router } from 'express';

import { areasRouter } from './areas.ts';
import { dataRouter } from './data.ts';
import { dimensionsRouter } from './dimensions.ts';
import { groupsRouter } from './groups.ts';
import { cacheControl, cors, handleError, notFound, PUBLIC_CACHE_CONTROL } from './http.ts';
import { indicatorsRouter } from './indicators.ts';
import { openApiRouter } from './openapi.ts';

export interface V0RoutesOptions {
  /**
   * The `Cache-Control` header of every cacheable response. The internal API's preview passes
   * `private, no-store`, because it shows a draft only its viewer may see.
   */
  cacheControl?: string;
  /**
   * Whether other websites may read the responses. The preview turns this off, because its
   * responses describe a draft and need the viewer's session.
   */
  crossOrigin?: boolean;
}

/**
 * Version 0 of the public API. Its errors are problem details, unlike the interim `/api`
 * routes, so it has its own not-found and error handlers, scoped to `/v0`.
 */
export function v0Routes(repositories: Repositories, options: V0RoutesOptions = {}): Router {
  const router = Router();

  if (options.crossOrigin ?? true) router.use('/v0', cors);
  router.use('/v0', cacheControl(options.cacheControl ?? PUBLIC_CACHE_CONTROL));
  router.use(openApiRouter());
  router.use(groupsRouter(repositories.reference));
  router.use(dimensionsRouter(repositories.reference));
  router.use(areasRouter(repositories.areas, repositories.reference));
  router.use(dataRouter(repositories));
  router.use(indicatorsRouter(repositories.indicators, repositories.reference));
  router.use('/v0', notFound);
  router.use('/v0', handleError);

  return router;
}
