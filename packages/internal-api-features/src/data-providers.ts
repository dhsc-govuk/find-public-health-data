import { type RequestAuthenticator, requireUser } from '@fphd/api-server';
import { canEditIndicators } from '@fphd/auth/permissions';
import { Router } from 'express';

import type { DataProvider } from './contract.ts';
import type { InternalDataProviderRepository } from './repositories.ts';

/** The providers a publisher chooses a numerator's or denominator's sources from. */
export function internalDataProvidersRouter(
  dataProviders: InternalDataProviderRepository,
  session: RequestAuthenticator,
): Router {
  const router = Router();

  router.get(
    '/api/internal/data-providers',
    requireUser(session, canEditIndicators),
    async (_request, response) => {
      const providers: DataProvider[] = await dataProviders.list();

      response.status(200).json(providers);
    },
  );

  return router;
}
