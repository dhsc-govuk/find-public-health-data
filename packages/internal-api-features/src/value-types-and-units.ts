import { type RequestAuthenticator, requireUser } from '@fphd/api-server';
import { canEditIndicators } from '@fphd/auth/permissions';
import { Router } from 'express';

import type { InternalValueTypeAndUnitRepository } from './repositories.ts';

/** The value types and units a publisher chooses from. */
export function internalValueTypesAndUnitsRouter(
  valueTypesAndUnits: InternalValueTypeAndUnitRepository,
  session: RequestAuthenticator,
): Router {
  const router = Router();

  router.get(
    '/api/internal/value-types-and-units',
    requireUser(session, canEditIndicators),
    async (_request, response) => {
      response.status(200).json(await valueTypesAndUnits.listOptions());
    },
  );

  return router;
}
