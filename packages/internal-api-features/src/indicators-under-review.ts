import { type RequestAuthenticator, requireApiSession, requireUser } from '@fphd/api-server';
import {
  canAssignReviewers,
  canDecideUpdates,
  canReviewIndicators,
  canSchedulePublication,
  indicatorListScope,
} from '@fphd/auth/permissions';
import { type Request, type Response, Router } from 'express';

import {
  assignedIndicatorSortQuerySchema,
  type IndicatorSort,
  type IndicatorsScheduled,
  type IndicatorsToReview,
  type IndicatorsUnderReview,
  indicatorSearchQuerySchema,
  indicatorSortQuerySchema,
  indicatorsUnderReviewSortQuerySchema,
  type UpdatesAwaitingDecision,
} from './contract.ts';
import type { IndicatorsUnderReviewSorts } from './indicator-list-repository.ts';
import { toListItem } from './indicators.ts';
import type { InternalIndicatorRepository } from './repositories.ts';

/**
 * The dashboard's search from the query string, or null after answering 400 for one that isn't
 * valid. An absent search is undefined, which lists every row.
 */
function searchFrom(request: Request, response: Response): string | undefined | null {
  const query = indicatorSearchQuerySchema.safeParse(request.query);

  if (!query.success) {
    response.status(400).json({ error: 'invalid_search' });
    return null;
  }

  return query.data.search;
}

/**
 * The list's sort from the query string, or null after answering 400 for one that isn't valid,
 * such as a column the list doesn't show. An absent sort is undefined, which keeps the list's own
 * order. The reviewer's list shows the reviewers, so it can be sorted by them.
 */
function sortFrom(
  request: Request,
  response: Response,
  schema: typeof indicatorSortQuerySchema | typeof assignedIndicatorSortQuerySchema,
): IndicatorSort | undefined | null {
  const query = schema.safeParse(request.query);

  if (!query.success) {
    response.status(400).json({ error: 'invalid_sort' });
    return null;
  }

  return query.data.sort;
}

/** The sorts of the unassigned and assigned lists, or null after answering 400 as `sortFrom` does. */
function underReviewSortsFrom(
  request: Request,
  response: Response,
): IndicatorsUnderReviewSorts | null {
  const query = indicatorsUnderReviewSortQuerySchema.safeParse(request.query);

  if (!query.success) {
    response.status(400).json({ error: 'invalid_sort' });
    return null;
  }

  return { unassigned: query.data.unassigned_sort, assigned: query.data.assigned_sort };
}

/**
 * The workflow's queues, unpaginated: every open submission an IMRG manager may see, the
 * submissions in review assigned to a reviewer, the approved indicators an admin schedules, and
 * the submitted updates the core team decides on.
 */
export function internalIndicatorsUnderReviewRouter(
  indicators: Pick<
    InternalIndicatorRepository,
    'listUnderReview' | 'listToReview' | 'listScheduled' | 'listAwaitingDecision'
  >,
  session: RequestAuthenticator,
): Router {
  const router = Router();

  router.get(
    '/api/internal/indicators-under-review',
    requireUser(session, canAssignReviewers),
    async (request, response) => {
      const search = searchFrom(request, response);
      if (search === null) return;
      const sorts = underReviewSortsFrom(request, response);
      if (sorts === null) return;

      const rows = await indicators.listUnderReview(
        indicatorListScope(requireApiSession(response)),
        search,
        sorts,
      );
      const body: IndicatorsUnderReview = {
        unassigned: rows.unassigned.map(toListItem),
        assigned: rows.assigned.map(toListItem),
      };

      response.status(200).json(body);
    },
  );

  router.get(
    '/api/internal/indicators-to-review',
    requireUser(session, canReviewIndicators),
    async (request, response) => {
      const search = searchFrom(request, response);
      if (search === null) return;
      const sort = sortFrom(request, response, assignedIndicatorSortQuerySchema);
      if (sort === null) return;

      const rows = await indicators.listToReview(requireApiSession(response).sub, search, sort);
      const body: IndicatorsToReview = { indicators: rows.map(toListItem) };

      response.status(200).json(body);
    },
  );

  router.get(
    '/api/internal/indicators-scheduled',
    requireUser(session, canSchedulePublication),
    async (request, response) => {
      const search = searchFrom(request, response);
      if (search === null) return;
      const sort = sortFrom(request, response, indicatorSortQuerySchema);
      if (sort === null) return;

      const rows = await indicators.listScheduled(
        indicatorListScope(requireApiSession(response)),
        search,
        sort,
      );
      const body: IndicatorsScheduled = { indicators: rows.map(toListItem) };

      response.status(200).json(body);
    },
  );

  router.get(
    '/api/internal/updates-awaiting-decision',
    requireUser(session, canDecideUpdates),
    async (request, response) => {
      const search = searchFrom(request, response);
      if (search === null) return;
      const sort = sortFrom(request, response, indicatorSortQuerySchema);
      if (sort === null) return;

      const rows = await indicators.listAwaitingDecision(
        indicatorListScope(requireApiSession(response)),
        search,
        sort,
      );
      const body: UpdatesAwaitingDecision = { indicators: rows.map(toListItem) };

      response.status(200).json(body);
    },
  );

  return router;
}
