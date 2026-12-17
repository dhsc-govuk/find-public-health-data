import { type IndicatorSort, indicatorSortValue } from '@fphd/internal-api-features/contract';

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
