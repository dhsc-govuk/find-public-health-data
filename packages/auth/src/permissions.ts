import type { ApiRole } from './roles.ts';

/** Who is asking, as a verified session states it. */
export interface SessionUser {
  readonly roles: readonly string[];
  readonly sub: string;
  readonly teams: readonly string[];
}

/** What the checks need to know about an indicator. */
export interface IndicatorAccess {
  /** The team that owns it, or null when no team does. */
  readonly teamId: string | null;
  /** The IMRG reviewers assigned to its draft's latest submission. */
  readonly reviewerIds: readonly string[];
}

/**
 * The indicators a list shows: every one, less those of any teams in `exceptTeamIds`, or those of
 * the given teams.
 */
export type IndicatorListScope =
  | { readonly all: true; readonly exceptTeamIds?: readonly string[] }
  | { readonly all: false; readonly teamIds: readonly string[] };

function holds(user: Pick<SessionUser, 'roles'>, role: ApiRole): boolean {
  return user.roles.includes(role);
}

/** Whether the user may use the internal service in this environment at all. */
export function canUseInternalService(user: Pick<SessionUser, 'roles'>): boolean {
  return holds(user, 'Access');
}

/** Whether the user may open the indicator list; `canSeeIndicator` decides which ones it shows. */
export function canListIndicators(user: SessionUser): boolean {
  return holds(user, 'Access');
}

/** The teams a new indicator may join: its creator's, who chooses one when there are several. */
export function teamsForNewIndicator(user: SessionUser): readonly string[] {
  return holds(user, 'Indicator.Create') ? user.teams : [];
}

export function canCreateIndicator(user: SessionUser): boolean {
  return teamsForNewIndicator(user).length > 0;
}

export function canCreateIndicatorInTeam(user: SessionUser, teamId: string): boolean {
  return teamsForNewIndicator(user).includes(teamId);
}

/** Whether the user edits indicators at all; `canEditIndicator` decides which ones. */
export function canEditIndicators(user: SessionUser): boolean {
  return holds(user, 'Indicator.Edit') || holds(user, 'Indicator.Edit.All');
}

/**
 * Whether the user may edit the indicator: a member of the team that owns it, or anyone who may
 * edit every indicator. An indicator with no team has no members, so only the latter.
 */
export function canEditIndicator(
  user: SessionUser,
  { teamId }: Pick<IndicatorAccess, 'teamId'>,
): boolean {
  return (
    holds(user, 'Indicator.Edit.All') ||
    (holds(user, 'Indicator.Edit') && teamId !== null && user.teams.includes(teamId))
  );
}

/**
 * Whether the user may tick the indicator's Team QA check: a publisher in the team that owns it.
 * Editing every indicator is not enough, because the check is the team's own. Whether the user
 * created the draft is judged with the draft.
 */
export function canConfirmQaCheck(
  user: SessionUser,
  { teamId }: Pick<IndicatorAccess, 'teamId'>,
): boolean {
  return holds(user, 'Indicator.Edit') && teamId !== null && user.teams.includes(teamId);
}

/** Whether the user may submit the indicator's draft for approval. The editors, for now. */
export function canSubmitIndicator(
  user: SessionUser,
  indicator: Pick<IndicatorAccess, 'teamId'>,
): boolean {
  return canEditIndicator(user, indicator);
}

/**
 * Whether the user may withdraw the draft's submission before reviewers are assigned. As
 * `canSubmitIndicator`.
 */
export function canWithdrawSubmission(
  user: SessionUser,
  indicator: Pick<IndicatorAccess, 'teamId'>,
): boolean {
  return canSubmitIndicator(user, indicator);
}

/** Whether the user may discard the indicator's draft. The editors. */
export function canDiscardDraft(
  user: SessionUser,
  indicator: Pick<IndicatorAccess, 'teamId'>,
): boolean {
  return canEditIndicator(user, indicator);
}

/** Whether the user may be assigned indicators to review; `canReviewIndicator` decides which. */
export function canReviewIndicators(user: Pick<SessionUser, 'roles'>): boolean {
  return holds(user, 'Indicator.Review');
}

export function canReviewIndicator(
  user: SessionUser,
  { reviewerIds }: Pick<IndicatorAccess, 'reviewerIds'>,
): boolean {
  return canReviewIndicators(user) && reviewerIds.includes(user.sub);
}

/** Whether the user may respond to the indicator's submission: one of its assigned reviewers. */
export function canRespondToReview(
  user: SessionUser,
  indicator: Pick<IndicatorAccess, 'reviewerIds'>,
): boolean {
  return canReviewIndicator(user, indicator);
}

/**
 * Whether the user may add notes to the indicator's review: one of its assigned reviewers. Only
 * a note's author edits it.
 */
export function canWriteReviewerNotes(
  user: SessionUser,
  indicator: Pick<IndicatorAccess, 'reviewerIds'>,
): boolean {
  return canReviewIndicator(user, indicator);
}

/** Whether the user sees everything about every indicator, whoever owns it. */
function readsEveryIndicator(user: SessionUser): boolean {
  return holds(user, 'Indicator.Read.All');
}

/**
 * Whether the user may read every reviewer's notes on the indicator: its assigned reviewers, and
 * anyone who sees everything about every indicator. Never an editor, for whom they are not
 * written.
 */
export function canReadReviewerNotes(
  user: SessionUser,
  indicator: Pick<IndicatorAccess, 'reviewerIds'>,
): boolean {
  return readsEveryIndicator(user) || canReviewIndicator(user, indicator);
}

/**
 * Whether the user may read what the publisher wrote for the indicator's reviewers. It admits
 * the users `canWorkOnIndicator` does, and is kept apart from it so the notes stay closed to
 * anyone a wider access to the indicator's work lets in later.
 */
export function canSeeNotesForReviewers(user: SessionUser, indicator: IndicatorAccess): boolean {
  return (
    readsEveryIndicator(user) ||
    canEditIndicator(user, indicator) ||
    canReviewIndicator(user, indicator)
  );
}

/**
 * Whether the user may read the indicator's history. It admits the users `canWorkOnIndicator`
 * does, and is kept apart from it so a wider access to the indicator's work decides the history
 * on its own.
 */
export function canSeeIndicatorHistory(user: SessionUser, indicator: IndicatorAccess): boolean {
  return (
    readsEveryIndicator(user) ||
    canEditIndicator(user, indicator) ||
    canReviewIndicator(user, indicator)
  );
}

/**
 * Whether the user works on the indicator: anyone who sees every indicator in full, one of its
 * editors or one of its assigned reviewers. Only they may open anything of the indicator's beyond
 * its overview and its metadata-only preview, and the API answers anyone else as if it did not
 * exist.
 */
export function canWorkOnIndicator(user: SessionUser, indicator: IndicatorAccess): boolean {
  return (
    readsEveryIndicator(user) ||
    canEditIndicator(user, indicator) ||
    canReviewIndicator(user, indicator)
  );
}

/**
 * Whether the user may see the indicator's overview and preview: anyone who sees every
 * indicator's overview, read only, and anyone who works on it. The preview shows only the
 * metadata of one they don't work on.
 */
export function canSeeIndicator(user: SessionUser, indicator: IndicatorAccess): boolean {
  return holds(user, 'Indicator.ReadOverview.All') || canWorkOnIndicator(user, indicator);
}

export function canAssignReviewers(user: SessionUser): boolean {
  return holds(user, 'Indicator.AssignReviewers');
}

/** Whether the user may confirm an approved indicator's publication date, and change it after. */
export function canSchedulePublication(user: SessionUser): boolean {
  return holds(user, 'Indicator.ApproveDate');
}

/** Whether the user may decide if a submitted update shows in the indicator's public history. */
export function canSetUpdateVisibility(user: SessionUser): boolean {
  return holds(user, 'Indicator.SetUpdateVisibility');
}

/** Whether the user may decide if a submitted update needs IMRG's review before publishing. */
export function canSetReviewRequirement(user: SessionUser): boolean {
  return holds(user, 'Indicator.SetReviewRequirement');
}

/**
 * Whether the user may decide what happens to a submitted update to a live indicator: send it to
 * IMRG, send it back for revisions, or approve it for publishing. The one decision covers both
 * of the document's permissions, so it needs both, until the page offers them apart.
 */
export function canDecideUpdates(user: SessionUser): boolean {
  return canSetUpdateVisibility(user) && canSetReviewRequirement(user);
}

/** Whether the user may manage the service's shared content, such as its topics. */
export function canManage(user: SessionUser): boolean {
  return holds(user, 'Topic.Edit');
}

export function canMoveIndicatorBetweenTeams(user: SessionUser): boolean {
  return holds(user, 'Indicator.MoveTeam');
}

/**
 * Whether the user browses every indicator from the dashboard in one list, whatever other roles
 * they hold: the core team. It checks `Team.Read.All`, which only they hold, rather than
 * `Indicator.Read.All`, which IMRG managers hold too and would give them the list as well. It's a
 * stand-in, which keeps today's dashboards until it's decided who should see every indicator in one
 * list.
 */
export function canBrowseAllIndicators(user: SessionUser): boolean {
  return holds(user, 'Team.Read.All');
}

/**
 * Whether the dashboard lists the user's teams' indicators apart from every other team's: a
 * publisher, unless they browse every indicator in one list.
 */
export function canBrowseOtherTeamsIndicators(user: SessionUser): boolean {
  return canEditIndicators(user) && !canBrowseAllIndicators(user);
}

/**
 * Whether the user publishes but is in no team, which means their account isn't set up correctly.
 * They can neither create an indicator nor have any of their own. Someone who browses every
 * indicator in one list doesn't count, as their dashboard doesn't depend on a team.
 */
export function isPublisherWithoutTeam(user: SessionUser): boolean {
  return holds(user, 'Indicator.Edit') && user.teams.length === 0 && !canBrowseAllIndicators(user);
}

export function canSeeTeamsAndUsers(user: SessionUser): boolean {
  return holds(user, 'Team.Read.All');
}

/**
 * The indicators `canSeeIndicator` lets the user see, as a list query filters them. Being
 * assigned to review an indicator adds nothing to the scope.
 */
export function indicatorListScope(user: SessionUser): IndicatorListScope {
  if (holds(user, 'Indicator.ReadOverview.All') || readsEveryIndicator(user)) {
    return { all: true };
  }

  return { all: false, teamIds: [] };
}

/** The teams the user publishes for. */
function publishingTeams(user: SessionUser): readonly string[] {
  return holds(user, 'Indicator.Edit') ? user.teams : [];
}

/** The indicators of the teams the user publishes for, however many more they may see. */
export function ownTeamsListScope(user: SessionUser): IndicatorListScope {
  return { all: false, teamIds: publishingTeams(user) };
}

/** The indicators the user may see outside the teams they publish for. */
export function otherTeamsListScope(user: SessionUser): IndicatorListScope {
  return indicatorListScope(user).all
    ? { all: true, exceptTeamIds: publishingTeams(user) }
    : { all: false, teamIds: [] };
}
