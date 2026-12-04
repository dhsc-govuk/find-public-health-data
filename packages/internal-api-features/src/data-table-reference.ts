import { type RequestAuthenticator, requireUser } from '@fphd/api-server';
import { canEditIndicators } from '@fphd/auth/permissions';
import { isOneOf } from '@fphd/utils/is-one-of';
import { Router } from 'express';

import { DATA_TABLE_REFERENCE_LISTS } from './data-table-reference-contract.ts';
import type { InternalDataUploadRepository } from './repositories.ts';

/** The reference data a data table must match, one list at a time, for the publisher guidance. */
export function dataTableReferenceRouter(
  dataUploads: InternalDataUploadRepository,
  session: RequestAuthenticator,
): Router {
  const router = Router();

  router.get(
    '/api/internal/data-table-reference/:list',
    requireUser(session, canEditIndicators),
    async (request, response) => {
      const { list } = request.params;

      if (!isOneOf(DATA_TABLE_REFERENCE_LISTS, list)) {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      response.status(200).json(await dataUploads.listReferenceData(list));
    },
  );

  return router;
}
