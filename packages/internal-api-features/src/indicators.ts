import {
  type RequestAuthenticator,
  requireApiActor,
  requireApiSession,
  requireUser,
} from '@fphd/api-server';
import {
  canCreateIndicator,
  canCreateIndicatorInTeam,
  canEditIndicator,
  canListIndicators,
  canWorkOnIndicator,
  type IndicatorListScope,
  indicatorListScope,
  otherTeamsListScope,
  ownTeamsListScope,
  type SessionUser,
} from '@fphd/auth/permissions';
import { Router } from 'express';

import {
  editVersionedSchema,
  type IndicatorAdminDetail,
  type IndicatorAdminListItem,
  type IndicatorAdminPage,
  type IndicatorAdminSummary,
  type IndicatorStartUpdateError,
  type IndicatorTaskList,
  indicatorAccess,
  indicatorCreateIdSchema,
  indicatorFieldSchema,
  indicatorListTeamsQuerySchema,
  indicatorNameSchema,
  indicatorPageQuerySchema,
  indicatorSearchQuerySchema,
  indicatorSortQuerySchema,
  indicatorTeamSchema,
  toFieldErrors,
} from './contract.ts';
import { editVersion } from './edit-version.ts';
import {
  guardedIndicator,
  requireIndicatorAccess,
  requireIndicatorViewer,
} from './indicator-access.ts';
import type {
  IndicatorAdminDetailRow,
  IndicatorAdminListRow,
  IndicatorAdminRow,
} from './indicator-list-repository.ts';
import { indicatorTaskList, taskListReview } from './indicator-task-list.ts';
import { mayDiscardDraft, stepsOpenTo } from './indicator-workflow.ts';
import type { InternalIndicatorRepository } from './repositories.ts';

export const INDICATORS_PAGE_SIZE = 10;

// Two indicators cannot share a slug, and the name is what the publisher chose, so the
// collision is reported against the name rather than the slug they never saw.
const NAME_TAKEN = 'An indicator with this name already exists';

function toSummary({
  draftLocked,
  draftResponseKind,
  draftReviewers,
  draftStatus,
  draftSubmissionStatus,
  draftUpdateDecision,
  id,
  indicatorStatus,
  name,
  teamId,
  updatedAt,
}: IndicatorAdminRow): IndicatorAdminSummary {
  return {
    id,
    name,
    teamId,
    updatedAt: updatedAt.toISOString(),
    indicatorStatus,
    draftStatus,
    draftLocked,
    draftSubmissionStatus,
    draftResponseKind,
    draftUpdateDecision,
    draftReviewers,
  };
}

export function toListItem(row: IndicatorAdminListRow): IndicatorAdminListItem {
  const { teamName, createdBy, lastEditedBy, draftFastTracked } = row;
  return {
    ...toSummary(row),
    teamName,
    createdBy,
    lastEditedBy,
    draftScheduledPublishAt: row.draftScheduledPublishAt?.toISOString() ?? null,
    draftFastTracked,
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

/** The version of a draft's name, which a rename must send back. */
function nameVersion(name: string): string {
  return editVersion({ name });
}

function toDetail(row: IndicatorAdminDetailRow, user: SessionUser): IndicatorAdminDetail {
  return {
    ...toSummary(row),
    shortId: row.shortId,
    publishedSlug: row.publishedSlug,
    draftSubmissionNumber: row.draftSubmissionNumber,
    draftScheduledPublishAt: row.draftScheduledPublishAt?.toISOString() ?? null,
    draftFastTrackReason: row.draftFastTrackReason,
    draftFirstSubmittedAt: row.draftFirstSubmittedAt?.toISOString() ?? null,
    draftResponse: row.draftResponse,
    nameVersion: nameVersion(row.name),
    draftUpdatedAt: row.draftUpdatedAt?.toISOString() ?? null,
    canDiscardDraft: mayDiscardDraft(user, row),
    actions: stepsOpenTo(user, row),
  };
}

/**
 * A list row as `user` may read it. A user who doesn't work on the indicator, such as a publisher
 * in another team, reads its statuses but not who reviews it.
 */
function listItemFor(user: SessionUser, item: IndicatorAdminListItem): IndicatorAdminListItem {
  return canWorkOnIndicator(user, indicatorAccess(item)) ? item : { ...item, draftReviewers: [] };
}

/**
 * The detail as `user` may read it. A user who doesn't work on the indicator reads its statuses
 * and publication date, but not its reviewers, its latest response, its submission's number and
 * date or when the draft was last edited.
 */
function detailFor(user: SessionUser, detail: IndicatorAdminDetail): IndicatorAdminDetail {
  return canWorkOnIndicator(user, indicatorAccess(detail))
    ? detail
    : {
        ...detail,
        draftReviewers: [],
        draftResponse: null,
        draftSubmissionNumber: null,
        draftFirstSubmittedAt: null,
        draftUpdatedAt: null,
      };
}

/** The indicators a list asks for: the user's own teams', other teams', or every one they see. */
function listScope(teams: 'own' | 'other' | undefined, user: SessionUser): IndicatorListScope {
  if (teams === 'own') return ownTeamsListScope(user);
  if (teams === 'other') return otherTeamsListScope(user);
  return indicatorListScope(user);
}

/**
 * The internal view of indicators, including the unpublished ones the public API never serves,
 * each user seeing those their roles allow. Mounted only by `internal-api`; `public-api` must
 * 404 every path.
 */
export function internalIndicatorsRouter(
  indicators: InternalIndicatorRepository,
  session: RequestAuthenticator,
): Router {
  const router = Router();
  const requireCreator = requireUser(session, canCreateIndicator);
  const requireLister = requireUser(session, canListIndicators);
  const requireEditor = requireIndicatorAccess(session, indicators, canEditIndicator);
  const requireViewer = requireIndicatorViewer(session, indicators);

  router.get('/api/internal/indicators', requireLister, async (request, response) => {
    const query = indicatorPageQuerySchema.safeParse(request.query);

    if (!query.success) {
      response.status(400).json({ error: 'invalid_page' });
      return;
    }

    const filter = indicatorListTeamsQuerySchema.safeParse(request.query);

    if (!filter.success) {
      response.status(400).json({ error: 'invalid_teams' });
      return;
    }

    const search = indicatorSearchQuerySchema.safeParse(request.query);

    if (!search.success) {
      response.status(400).json({ error: 'invalid_search' });
      return;
    }

    const sort = indicatorSortQuerySchema.safeParse(request.query);

    if (!sort.success) {
      response.status(400).json({ error: 'invalid_sort' });
      return;
    }

    const { page } = query.data;
    const user = requireApiSession(response);
    const scope = listScope(filter.data.teams, user);
    const rows = await indicators.listPage(
      page,
      INDICATORS_PAGE_SIZE,
      scope,
      search.data.search,
      sort.data.sort,
    );
    const body: IndicatorAdminPage = {
      indicators: rows.indicators.map((row) => listItemFor(user, toListItem(row))),
      page,
      pageSize: INDICATORS_PAGE_SIZE,
      total: rows.total,
    };

    response.status(200).json(body);
  });

  router.post('/api/internal/indicators', requireCreator, async (request, response) => {
    const session = requireApiSession(response);
    const team = indicatorTeamSchema.safeParse(request.body);

    if (!team.success) {
      response.status(400).json({ error: 'invalid_team' });
      return;
    }

    const { teamId } = team.data;

    if (!canCreateIndicatorInTeam(session, teamId)) {
      response.status(403).json({ error: 'forbidden' });
      return;
    }

    const identity = indicatorCreateIdSchema.safeParse(request.body);

    if (!identity.success) {
      response.status(400).json({ error: 'invalid_id' });
      return;
    }

    const submission = indicatorNameSchema.safeParse(request.body);

    if (!submission.success) {
      response.status(400).json({
        error: 'validation_failed',
        fieldErrors: toFieldErrors(submission.error, indicatorFieldSchema),
      });
      return;
    }

    const created = await indicators.createDraft(
      identity.data.id,
      submission.data,
      requireApiActor(request, response),
      teamId,
    );

    if (!created.ok && created.reason === 'id_taken') {
      response.status(409).json({ error: 'id_taken' });
      return;
    }

    if (!created.ok) {
      response.status(409).json({ error: 'slug_taken', fieldErrors: { name: NAME_TAKEN } });
      return;
    }

    // A repeat of a create that went through, such as a double click, created nothing to log.
    if (!created.repeated) {
      request.log.info(
        { indicatorId: created.indicatorId, shortId: created.shortId },
        'Indicator created',
      );
    }

    const row = await indicators.findById(created.indicatorId);

    if (!row) throw new Error('the indicator just created could not be read back');

    response.status(201).json(toDetail(row, session));
  });

  router.patch('/api/internal/indicators/:id', requireEditor, async (request, response) => {
    const { id } = guardedIndicator(response);

    const versioned = editVersionedSchema.safeParse(request.body);

    if (!versioned.success) {
      response.status(400).json({ error: 'invalid_version' });
      return;
    }

    const submission = indicatorNameSchema.safeParse(request.body);

    if (!submission.success) {
      // As a section save does, a locked draft answers locked before its refused answers.
      if ((await indicators.findById(id))?.draftLocked) {
        response.status(409).json({ error: 'locked' });
        return;
      }

      response.status(400).json({
        error: 'validation_failed',
        fieldErrors: toFieldErrors(submission.error, indicatorFieldSchema),
      });
      return;
    }

    const actor = requireApiActor(request, response);
    // No lists: the repository leaves the ones it is not given alone.
    const result = await indicators.updateDraft(id, 'name', submission.data, {}, actor, {
      version: versioned.data.version,
      versionOf: (draft) => nameVersion(draft.name),
    });

    if (!result.ok) {
      if (result.reason === 'changed') {
        response.status(409).json({ error: 'changed', version: result.version });
        return;
      }

      if (result.reason === 'slug_taken') {
        response.status(409).json({ error: 'slug_taken', fieldErrors: { name: NAME_TAKEN } });
        return;
      }

      if (result.reason === 'locked') {
        response.status(409).json({ error: 'locked' });
        return;
      }

      // A published indicator is edited by opening a draft first, so until then there is no
      // draft to rename and the page the publisher asked for does not exist.
      response.status(404).json({ error: 'no_draft' });
      return;
    }

    const row = await indicators.findById(id);

    if (!row) throw new Error('the indicator just renamed could not be read back');

    request.log.info({ indicatorId: row.id, shortId: row.shortId }, 'Indicator renamed');
    response.status(200).json(toDetail(row, requireApiSession(response)));
  });

  // Opens a draft of a live indicator from its published version, so a publisher can update it.
  // The draft is the indicator's one unpublished version, so a repeat opens no second one.
  router.post('/api/internal/indicators/:id/draft', requireEditor, async (request, response) => {
    const { id } = guardedIndicator(response);

    const result = await indicators.draftFromPublished(id, requireApiActor(request, response));

    if (!result.ok) {
      response.status(409).json({ error: result.reason } satisfies IndicatorStartUpdateError);
      return;
    }

    request.log.info({ indicatorId: id }, 'Indicator update started');
    response.status(204).end();
  });

  router.get(
    '/api/internal/indicators/:id/task-list',
    requireEditor,
    async (_request, response) => {
      const { id } = guardedIndicator(response);

      // Apart, so the section reads that share findDraftState do not carry the round or the
      // published answers.
      const [row, round, published] = await Promise.all([
        indicators.findDraftState(id),
        indicators.findRevisionRound(id),
        indicators.findPublishedAnswers(id),
      ]);

      if (!row) {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      // A published indicator is edited by opening a draft first, so until then there is no
      // task list to show and the page the publisher asked for does not exist.
      if (!row.draft) {
        response.status(404).json({ error: 'no_draft' });
        return;
      }

      const body: IndicatorTaskList = {
        ...indicatorTaskList({
          indicator: {
            id: row.id,
            shortId: row.shortId,
            indicatorStatus: row.indicatorStatus,
            draftStatus: row.draftStatus,
            draftSubmissionStatus: row.draftSubmissionStatus,
            draftResponseKind: row.draftResponseKind,
            draftUpdateDecision: row.draftUpdateDecision,
          },
          draft: { ...row.draft, ciMethodKind: row.draftCiMethodKind },
          published: published ?? null,
          review: taskListReview(round),
        }),
        draftUpdatedAt: row.draft.updatedAt.toISOString(),
        editable: !row.draft.isLocked,
        actions: stepsOpenTo(requireApiSession(response), {
          ...row,
          draftLocked: row.draft.isLocked,
        }),
      };

      response.status(200).json(body);
    },
  );

  router.get('/api/internal/indicators/:id', requireViewer, async (_request, response) => {
    const { id } = guardedIndicator(response);

    const row = await indicators.findById(id);

    if (!row) {
      response.status(404).json({ error: 'not_found' });
      return;
    }

    const user = requireApiSession(response);
    response.status(200).json(detailFor(user, toDetail(row, user)));
  });

  return router;
}
