import { type RequestAuthenticator, requireApiSession } from '@fphd/api-server';
import { canWorkOnIndicator } from '@fphd/auth/permissions';
import type { FoundIndicatorDetail, Repositories } from '@fphd/db';
import type { IndicatorDataState } from '@fphd/utils/indicator-page';
import { Router } from 'express';

import { PREVIEW_API_PATH } from './contract.ts';
import { guardedIndicator, requireIndicatorViewer } from './indicator-access.ts';
import type { PreviewRepositories, PreviewVersion } from './preview-repository.ts';
import type { InternalIndicatorRepository } from './repositories.ts';

/**
 * The preview's detail: the detail as the preview's views hold it, with the questions the draft
 * leaves unanswered, and whether the preview can show its data.
 */
export type PreviewIndicatorDetail = FoundIndicatorDetail & { dataState: IndicatorDataState };

/**
 * The public API's routes, which `@fphd/public-api-features` builds and the app passes in. The
 * preview gives them its own repositories and its own detail.
 */
export type PublicApiRoutes = (
  repositories: Repositories,
  options: {
    detailBody: (
      found: FoundIndicatorDetail,
      indicatorId: string,
    ) => Promise<PreviewIndicatorDetail | undefined>;
    v0: { cacheControl: string; crossOrigin: boolean };
  },
) => Router;

export interface InternalPreviewRepository {
  /** The draft or scheduled version the indicator's preview shows, or undefined for neither. */
  findVersion(indicatorId: string): Promise<PreviewVersion | undefined>;
  /** The repositories a preview of `version` reads through, made for one request. */
  repositoriesFor(version: PreviewVersion): PreviewRepositories;
}

/**
 * The one path a user who doesn't work on the indicator may ask its preview for: the detail, by
 * the short id the preview page asks with. Only digits follow the prefix, so no other public
 * route, such as the search or the facets, can match it in any case, encoding or with a trailing
 * slash.
 */
const METADATA_ONLY_PATH = /^\/api\/indicators\/\d+$/;

/**
 * The public API again, under `PREVIEW_API_PATH`, showing the indicator's draft or scheduled
 * version as if it alone had been published. Anyone who can see the indicator's overview can
 * preview it, but a user who doesn't work on it, such as a publisher in another team, sees only
 * its metadata: its detail says so, and every other path is not found. The server chooses the
 * version, so the address never names one. Each request gets repositories of its own, because
 * what they read depends on the version.
 */
export function indicatorPreviewRouter(
  preview: InternalPreviewRepository,
  indicators: InternalIndicatorRepository,
  session: RequestAuthenticator,
  publicRoutes: PublicApiRoutes,
): Router {
  const router = Router();
  const requireViewer = requireIndicatorViewer(session, indicators);

  router.use(PREVIEW_API_PATH, requireViewer, async (request, response, next) => {
    const { id, access } = guardedIndicator(response);
    const metadataOnly = !canWorkOnIndicator(requireApiSession(response), access);

    if (metadataOnly && !METADATA_ONLY_PATH.test(request.path)) {
      response.status(404).json({ error: 'not_found' });
      return;
    }

    const version = await preview.findVersion(id);

    if (version === undefined) {
      response.status(404).json({ error: 'no_draft' });
      return;
    }

    const repositories = preview.repositoriesFor(version);
    // The preview's detail endpoint answers with the detail as found, which the public one
    // never does, so the preview page can show what the draft leaves unanswered.
    // A user who doesn't work on the indicator gets its own detail alone, so a short id that
    // names any other indicator is not found.
    const detailBody = async (
      found: FoundIndicatorDetail,
      indicatorId: string,
    ): Promise<PreviewIndicatorDetail | undefined> => {
      if (metadataOnly)
        return indicatorId === id ? { ...found, dataState: 'metadata-only' } : undefined;
      const dataState = await repositories.findDataState(indicatorId);
      return dataState === undefined ? undefined : { ...found, dataState };
    };

    // A draft is for its viewer alone, so no cache may keep the public API's answers about it,
    // and no other website may read them.
    publicRoutes(repositories, {
      detailBody,
      v0: { cacheControl: 'private, no-store', crossOrigin: false },
    })(request, response, next);
  });

  return router;
}
