import { DIRECTORY_REPORT, type RequestAuthenticator, requireScope } from '@fphd/api-server';
import { canAssignReviewers } from '@fphd/auth/permissions';
import { Router } from 'express';

import {
  type ReviewerOptions,
  type ReviewerOptionsError,
  reviewerOptionsRequestSchema,
} from './contract.ts';
import { guardedIndicator, requireIndicatorAccess } from './indicator-access.ts';
import type { InternalIndicatorRepository, InternalReviewerRepository } from './repositories.ts';

/**
 * Finds the FPHD users with the given Entra object ids, leaving out anyone who has never signed
 * in to FPHD.
 */
export type UserIdFinder = (oids: readonly string[]) => Promise<string[]>;

/**
 * The reviewers an IMRG manager may assign to an indicator, out of the people the caller says are
 * in the reviewer groups. It's a POST so that the list of people stays out of URLs and logs.
 */
export function reviewersRouter(
  reviewers: InternalReviewerRepository,
  indicators: Pick<InternalIndicatorRepository, 'findAccess'>,
  session: RequestAuthenticator,
  findUserIds: UserIdFinder,
): Router {
  const router = Router();

  router.post(
    '/api/internal/indicators/:id/reviewer-options',
    requireIndicatorAccess(session, indicators, canAssignReviewers),
    requireScope(DIRECTORY_REPORT),
    async (request, response) => {
      const { id } = guardedIndicator(response);

      const body = reviewerOptionsRequestSchema.safeParse(request.body);

      if (!body.success) {
        response.status(400).json({ error: 'invalid_request' } satisfies ReviewerOptionsError);
        return;
      }

      const roleHolderIds = await findUserIds(body.data.reviewerOids);

      response.status(200).json({
        reviewers: await reviewers.listOptions(id, roleHolderIds),
      } satisfies ReviewerOptions);
    },
  );

  return router;
}
