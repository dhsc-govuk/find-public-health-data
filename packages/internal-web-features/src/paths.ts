import {
  type CheckColumnKey,
  DATA_TABLE_ROWS_PER_PAGE,
  type IndicatorSort,
  type IndicatorTaskKey,
  indicatorSortValue,
} from '@fphd/internal-api-features/contract';
import type { DataUpdateKind } from '@fphd/utils/data-update';

/** The query parameter with the kinds of update chosen for a data table: `add.revise`. */
export const UPDATE_KINDS_PARAM = 'updateKinds';

export const DASHBOARD_PATH = '/dashboard';

/** The tab, for a user offered several, that holds the indicators they create and edit. */
export const CREATE_AND_EDIT_TAB = 'create-and-edit';

/** The tab, for a user offered several who may not create, that holds every indicator. */
export const ALL_INDICATORS_TAB = 'all-indicators';

/** The publisher's tab that holds their teams' indicators. */
export const YOUR_TEAMS_TAB = 'your-teams';

/** The publisher's tab that holds every other team's indicators. */
export const ALL_OTHER_TAB = 'all-other';

/** The query parameter of a list's page: `page`, or `otherPage` for other teams' indicators. */
export type DashboardPageKey = 'page' | 'otherPage';

/** The page each list is on, by its query parameter; a list left out is on its first page. */
export type DashboardPages = Partial<Record<DashboardPageKey, number>>;

/**
 * Each table's sort parameter, so each table sorts on its own. The indicator list's is `sort`,
 * as its page's is `page`, and every other table's is named after the table.
 */
export const DASHBOARD_SORT_KEYS = {
  unassigned: 'unassigned_sort',
  assigned: 'assigned_sort',
  review: 'review_sort',
  scheduled: 'scheduled_sort',
  decision: 'decision_sort',
  list: 'sort',
  other: 'other_sort',
} as const;

export type DashboardTable = keyof typeof DASHBOARD_SORT_KEYS;

export const DASHBOARD_TABLES = Object.keys(DASHBOARD_SORT_KEYS) as DashboardTable[];

/** The sort each table is in; a table left out is in its own order. */
export type DashboardSorts = Partial<Record<DashboardTable, IndicatorSort>>;

/** What a dashboard address keeps: each list's page, each table's sort, the tab and the search. */
export interface DashboardState {
  pages?: DashboardPages;
  sorts?: DashboardSorts;
  tab?: string | undefined;
  search?: string | undefined;
}

/**
 * The first page of every list, in its own order, is the bare path, so the canonical address has
 * no query string. A tab, when given, keeps a user offered several on the one they paged or
 * sorted in, and a search keeps the lists narrowed to its matches.
 */
export function dashboardPath({ pages = {}, sorts = {}, tab, search }: DashboardState): string {
  const query = new URLSearchParams();
  if (search !== undefined) query.set('search', search);
  for (const key of ['page', 'otherPage'] as const) {
    const page = pages[key];
    if (page !== undefined && page !== 1) query.set(key, String(page));
  }
  for (const table of DASHBOARD_TABLES) {
    const sort = sorts[table];
    if (sort !== undefined) query.set(DASHBOARD_SORT_KEYS[table], indicatorSortValue(sort));
  }
  if (tab !== undefined) query.set('tab', tab);
  const queryString = query.toString();
  return queryString === '' ? DASHBOARD_PATH : `${DASHBOARD_PATH}?${queryString}`;
}

export function indicatorOverviewPath(id: string): string {
  return `${DASHBOARD_PATH}/indicators/${encodeURIComponent(id)}`;
}

/** Where an IMRG manager assigns the reviewers of the draft's submission, or changes them. */
export function indicatorAssignReviewersPath(id: string): string {
  return `${indicatorOverviewPath(id)}/assign-reviewers`;
}

/** Where an admin confirms the approved draft's publication date, or changes it once confirmed. */
export function indicatorPublicationDatePath(id: string): string {
  return `${indicatorOverviewPath(id)}/publication-date`;
}

/** The query parameter naming the reviewer's note the overview's form edits. */
export const EDIT_NOTE_PARAM = 'note';

/** The overview with the reviewer's note `noteId` in the notes form, scrolled to it. */
// The fragment is fieldInputId('reviewerNote') spelt out: the loader's modules keep clear of @fphd/ui.
export function reviewerNoteEditPath(id: string, noteId: string): string {
  return `${indicatorOverviewPath(id)}?${new URLSearchParams({ [EDIT_NOTE_PARAM]: noteId })}#reviewerNote-input`;
}

/** The query parameter naming the page the preview was opened from, for its back link. */
export const PREVIEW_FROM_PARAM = 'from';

/** The pages a preview opens from: the task list, or by default the indicator's overview. */
export type PreviewOpenedFrom = 'task-list' | 'overview';

/** The preview of the indicator's draft or scheduled version, as the public page would show it. */
export function indicatorPreviewPath(id: string, from?: PreviewOpenedFrom): string {
  const path = `${indicatorOverviewPath(id)}/preview`;
  return from === 'task-list' ? `${path}?${PREVIEW_FROM_PARAM}=task-list` : path;
}

/**
 * The pages of a reviewer's response, in the order the journey may visit them. A response to an
 * update starts on its own approval page and may go on to the revisions page.
 */
export type ReviewResponsePage =
  | 'response-type'
  | 'date'
  | 'approval'
  | 'update-approval'
  | 'revisions';

/** A page of the reviewer's response, with `search` carrying the answers so far. */
export function reviewResponsePath(id: string, page: ReviewResponsePage, search = ''): string {
  return `${indicatorOverviewPath(id)}/review/${page}${search}`;
}

/**
 * "What should happen to this update?", where the core team decides. `decision` reopens the page
 * with that answer chosen, as the revisions page's back link does.
 */
export function updateDecisionPath(id: string, decision?: string): string {
  const path = `${indicatorOverviewPath(id)}/update-decision`;
  return decision === undefined ? path : `${path}?${new URLSearchParams({ decision })}`;
}

/** What the core team asks to revise or clarify, on the submission it was shown. */
export function updateRevisionsPath(id: string, submissionNumber: number): string {
  const search = new URLSearchParams({ submission: String(submissionNumber) });
  return `${indicatorOverviewPath(id)}/update-decision/revisions?${search}`;
}

/** The publishing journey, which is separate from the dashboard the indicators are listed on. */
const PUBLISH_PATH = '/publish';

export const NEW_INDICATOR_PATH = `${PUBLISH_PATH}/indicators/new`;

/** Where a publisher in several teams chooses the one a new indicator joins, before naming it. */
export const NEW_INDICATOR_TEAM_PATH = `${NEW_INDICATOR_PATH}/team`;

/** The name page of a new indicator that joins the team given. */
export function newIndicatorPath(teamId: string): string {
  return `${NEW_INDICATOR_PATH}?${new URLSearchParams({ team: teamId })}`;
}

function indicatorPublishPath(id: string, page: string): string {
  return `${PUBLISH_PATH}/indicators/${encodeURIComponent(id)}/${page}`;
}

export function indicatorTaskListPath(id: string): string {
  return indicatorPublishPath(id, 'task-list');
}

/** Where the overview posts to open a draft of a live indicator, to update it. */
export function indicatorStartUpdatePath(id: string): string {
  return indicatorPublishPath(id, 'start-update');
}

/** Where the task list posts to fill in the draft's remaining tasks with sample answers. */
export function indicatorSampleAnswersPath(id: string): string {
  return indicatorPublishPath(id, 'sample-answers');
}

/** The publisher's reply to the round of review that sent the draft back. */
export function indicatorRevisionResponsePath(id: string): string {
  return indicatorPublishPath(id, 'revision-response');
}

/** The page that confirms withdrawing the draft's submission for approval. */
export function indicatorWithdrawalPath(id: string): string {
  return indicatorPublishPath(id, 'withdraw-submission');
}

/** The page that confirms discarding the draft. */
export function indicatorDiscardPath(id: string): string {
  return indicatorPublishPath(id, 'discard-draft');
}

/** Each section of a draft has a page, named by its task key. */
export function indicatorSectionPath(id: string, section: IndicatorTaskKey): string {
  return indicatorPublishPath(id, section);
}

/**
 * A data table page's path, with the kinds of update chosen for the file, if any. They share one
 * query parameter because the router's link component throws on one that is repeated.
 */
function withUpdateKinds(path: string, kinds: readonly DataUpdateKind[]): string {
  return kinds.length === 0 ? path : `${path}?${UPDATE_KINDS_PARAM}=${kinds.join('.')}`;
}

/**
 * The page where the data table's file is uploaded. For an update, it needs the kinds of update
 * chosen. Without them, it sends the publisher to the page that asks for them.
 */
export function indicatorDataTablePath(id: string, kinds: readonly DataUpdateKind[] = []): string {
  return withUpdateKinds(indicatorPublishPath(id, 'data-table'), kinds);
}

/** The page that asks an update how its data table changes the live data, with `kinds` chosen. */
export function indicatorDataTableUpdatePath(
  id: string,
  kinds: readonly DataUpdateKind[] = [],
): string {
  return withUpdateKinds(indicatorPublishPath(id, 'data-table/update'), kinds);
}

/** Where a refused data table's problems are listed until a later upload loads. */
export function indicatorDataTableProblemsPath(id: string): string {
  return indicatorPublishPath(id, 'data-table/problems');
}

/** The page where the publisher checks and confirms an uploaded data table. */
export function indicatorDataTableCheckPath(
  id: string,
  {
    page = 1,
    rowsPerPage,
    filterIds = [],
  }: { page?: number; rowsPerPage?: number; filterIds?: readonly string[] } = {},
): string {
  const query = new URLSearchParams([
    ...(page === 1 ? [] : [['page', String(page)]]),
    ...(rowsPerPage === undefined || String(rowsPerPage) === DATA_TABLE_ROWS_PER_PAGE[0]
      ? []
      : [['rowsPerPage', String(rowsPerPage)]]),
    ...filterIds.map((id) => ['f', id]),
  ]).toString();
  return `${indicatorPublishPath(id, 'data-table/check')}${query === '' ? '' : `?${query}`}`;
}

/** Where the check page's scripts read the values of a column of the data table. */
export function indicatorDataTableValuesPath(id: string, column: CheckColumnKey): string {
  return `${indicatorPublishPath(id, 'data-table/values')}?column=${column}`;
}
