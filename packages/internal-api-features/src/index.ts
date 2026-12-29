import type { RequestAuthenticator } from '@fphd/api-server';
import type { BlobStorage } from '@fphd/internal-storage';
import { Router } from 'express';
import { ciMethodsRouter } from './ci-methods.ts';
import { dataProvidersRouter } from './data-providers.ts';
import { dataTableCheckRouter } from './data-table/data-table-check.ts';
import { dataTableReferenceRouter } from './data-table/data-table-reference.ts';
import { dataUploadsRouter } from './data-table/data-uploads.ts';
import { indicatorDiscardRouter } from './indicator-discard.ts';
import { indicatorHistoryRouter } from './indicator-history.ts';
import { indicatorPreviewRouter, type PublicApiRoutes } from './indicator-preview.ts';
import { indicatorSchedulingRouter } from './indicator-scheduling.ts';
import { indicatorSubmissionsRouter } from './indicator-submissions.ts';
import { indicatorsRouter } from './indicators.ts';
import { indicatorsUnderReviewRouter } from './indicators-under-review.ts';
import { notesForReviewersRouter } from './notes-for-reviewers.ts';
import type { InternalRepositories } from './repositories.ts';
import { reviewerNotesRouter } from './reviewer-notes.ts';
import { reviewersRouter, type UserIdFinder } from './reviewers.ts';
import { revisionResponseRouter } from './revision-response.ts';
import { indicatorSectionsRouter } from './sections/indicator-sections.ts';
import { type SignInsOptions, signInsRouter } from './sign-ins.ts';
import { tagsRouter } from './tags.ts';
import { topicContentRouter } from './topic-content.ts';
import { topicIndicatorsRouter } from './topic-indicators.ts';
import { topicsRouter } from './topics.ts';
import { updateDecisionRouter } from './update-decision.ts';
import { valueTypesAndUnitsRouter } from './value-types-and-units.ts';

export { INTERNAL_API_BODY_LIMITS } from './body-limits.ts';
export type {
  InternalPreviewRepository,
  PreviewIndicatorDetail,
  PublicApiRoutes,
} from './indicator-preview.ts';
export { createInternalRepositories, type InternalRepositories } from './repositories.ts';
export type { SignInsOptions } from './sign-ins.ts';

export interface InternalApiDependencies {
  repositories: InternalRepositories;
  session: RequestAuthenticator;
  storage: BlobStorage;
  /** The public API's routes, which the preview mounts again on its own views. */
  publicRoutes: PublicApiRoutes;
  /** What the sign-in endpoint needs to know about the environment's tokens and teams. */
  signIns: SignInsOptions;
}

/**
 * Every route on the internal-only surface, in one router. `public-api` never mounts this,
 * and `tools/artefact-boundary` checks that no public artifact can reach it.
 */
export function internalApiRoutes({
  repositories,
  session,
  storage,
  publicRoutes,
  signIns,
}: InternalApiDependencies): Router {
  const router = Router();
  const findUserIds: UserIdFinder = (oids) => repositories.users.findIds(signIns.issuer, oids);

  router.use(signInsRouter(repositories.users, session, signIns));
  router.use(indicatorsRouter(repositories.indicators, session));
  router.use(
    indicatorPreviewRouter(repositories.preview, repositories.indicators, session, publicRoutes),
  );
  router.use(indicatorsUnderReviewRouter(repositories.indicators, session));
  router.use(indicatorSectionsRouter(repositories, session));
  router.use(indicatorSubmissionsRouter(repositories.indicators, session, findUserIds));
  router.use(indicatorDiscardRouter(repositories.indicators, storage, session));
  router.use(indicatorSchedulingRouter(repositories.indicators, session));
  router.use(updateDecisionRouter(repositories.indicators, session));
  router.use(
    reviewersRouter(repositories.reviewers, repositories.indicators, session, findUserIds),
  );
  router.use(notesForReviewersRouter(repositories.indicators, session));
  router.use(indicatorHistoryRouter(repositories.indicators, session));
  router.use(reviewerNotesRouter(repositories.reviewerNotes, repositories.indicators, session));
  router.use(revisionResponseRouter(repositories.indicators, session));
  router.use(
    dataUploadsRouter(repositories.dataUploads, repositories.indicators, storage, session),
  );
  router.use(dataTableCheckRouter(repositories.dataUploads, repositories.indicators, session));
  router.use(dataTableReferenceRouter(repositories.dataUploads, session));
  router.use(ciMethodsRouter(repositories.ciMethods, session));
  router.use(tagsRouter(repositories.tags, session));
  router.use(dataProvidersRouter(repositories.dataProviders, session));
  router.use(topicsRouter(repositories.topics, session));
  router.use(topicIndicatorsRouter(repositories.topics, session));
  router.use(topicContentRouter(repositories.topics, session));
  router.use(valueTypesAndUnitsRouter(repositories.valueTypesAndUnits, session));

  return router;
}
