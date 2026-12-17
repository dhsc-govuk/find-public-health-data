import type { IndicatorSort } from '@fphd/internal-api-features/contract';
import {
  Button,
  ErrorMessage,
  GridColumn,
  GridRow,
  NotificationBanner,
  Pagination,
  Tabs,
} from '@fphd/ui';
import type { ReactNode } from 'react';
import { NEW_INDICATOR_PATH } from '../publish-paths.ts';
import {
  INDICATOR_HEADINGS,
  INDICATOR_KEYS,
  INDICATOR_SORT_COLUMNS,
  indicatorCells,
} from './indicator-cells.tsx';
import type { IndicatorAdminListItem, IndicatorsUnderReview } from './loader.ts';
import type { DashboardNotification } from './notifications.ts';
import {
  ALL_INDICATORS_TAB,
  ALL_OTHER_TAB,
  CREATE_AND_EDIT_TAB,
  type DashboardPageKey,
  type DashboardPages,
  type DashboardSorts,
  type DashboardTable,
  dashboardPath,
  YOUR_TEAMS_TAB,
} from './paths.ts';
import { DashboardSearch } from './search-form.tsx';
import { SortableTable } from './sortable-table.tsx';
import {
  AssignedTable,
  AwaitingDecisionTable,
  ReviewTable,
  ScheduledTable,
  UnassignedTable,
} from './under-review-tables.tsx';

export interface IndicatorList {
  canCreate: boolean;
  indicators: IndicatorAdminListItem[];
  page: number;
  totalPages: number;
}

/** The dashboard as the address shows it, which every link on it keeps. */
interface DashboardAddress {
  search: string | undefined;
  sorts: DashboardSorts;
  pages: DashboardPages;
}

/** Each paged list's page parameter. */
const PAGE_KEYS: Partial<Record<DashboardTable, DashboardPageKey>> = {
  list: 'page',
  other: 'otherPage',
};

/**
 * The address that shows `table` in a new sort, on the tab that holds it. The table goes back to
 * its first page, and every other table keeps its page and sort.
 */
function sortHrefFor(address: DashboardAddress, table: DashboardTable, tab: string | undefined) {
  const pageKey = PAGE_KEYS[table];
  const pages = Object.fromEntries(
    Object.entries(address.pages).filter(([key]) => key !== pageKey),
  ) as DashboardPages;
  return (sort: IndicatorSort) =>
    dashboardPath({
      search: address.search,
      pages,
      sorts: { ...address.sorts, [table]: sort },
      tab,
    });
}

interface IndicatorListSectionProps extends IndicatorList {
  /** Which of the two lists this is: the user's own, or other teams' indicators. */
  table: 'list' | 'other';
  /** The tab the list is in, which its page and sort links keep open. */
  tab: string | undefined;
  /** The dashboard's address, which the list's links keep for the other tables. */
  address: DashboardAddress;
  /** The list's name, beside another list, which its table and pagination are named by. */
  name?: string | undefined;
  /** Whether the list is that of a publisher in no team, which says why it is empty instead. */
  teamless?: boolean;
}

const NO_MATCHES = 'No indicators match your search.';

const OTHER_LABEL = 'All other indicators';

const NO_TEAM_ERROR =
  'Your account has not been set up correctly. It is not in a team, so you cannot create ' +
  'indicators. Contact your admin to fix this, then sign out and sign in again.';

/** A list's table, or with a search that matched none of its indicators, a message saying so. */
function tableOrNoMatches(search: string | undefined, indicators: unknown[], table: ReactNode) {
  return search !== undefined && indicators.length === 0 ? (
    <p className="govuk-body">{NO_MATCHES}</p>
  ) : (
    table
  );
}

function IndicatorListSection({
  canCreate,
  indicators,
  page,
  totalPages,
  table,
  tab,
  address,
  name,
  teamless = false,
}: IndicatorListSectionProps) {
  if (teamless) return <ErrorMessage>{NO_TEAM_ERROR}</ErrorMessage>;

  const { search, sorts, pages } = address;
  const pageKey = table === 'list' ? 'page' : 'otherPage';
  // Plain anchors: the router-aware link would also mark every link to the bare path as current.
  const pageLink = (number: number) => ({
    href: dashboardPath({ search, sorts, pages: { ...pages, [pageKey]: number }, tab }),
    forceExternal: true,
    ...(number === page ? { 'aria-current': 'page' as const } : {}),
  });

  return (
    <>
      {canCreate ? <Button href={NEW_INDICATOR_PATH}>Create new indicator</Button> : null}
      {indicators.length === 0 ? (
        <p className="govuk-body">
          {search === undefined ? 'There are no indicators for you to see yet.' : NO_MATCHES}
        </p>
      ) : (
        <SortableTable
          name={name ?? 'Indicators'}
          ownOrder="most recently edited first"
          headings={INDICATOR_HEADINGS}
          keys={INDICATOR_KEYS}
          sortColumns={INDICATOR_SORT_COLUMNS}
          rows={indicators.map((indicator) => ({
            id: indicator.id,
            cells: indicatorCells(indicator),
          }))}
          sort={sorts[table]}
          sortHref={sortHrefFor(address, table, tab)}
        />
      )}
      {totalPages > 1 ? (
        <Pagination
          currentPage={page}
          landmarkLabel={name === undefined ? 'Pagination' : `${name} pagination`}
          links={Array.from({ length: totalPages }, (_, index) => pageLink(index + 1))}
        />
      ) : null}
    </>
  );
}

function countedLabel(label: string, count: number): string {
  return count > 0 ? `${label} (${count})` : label;
}

interface DashboardPageProps {
  /** The search every list matches; undefined when the lists are unfiltered. */
  search?: string | undefined;
  /** The sort each table is in; a table left out is in its own order. */
  sorts?: DashboardSorts;
  underReview: IndicatorsUnderReview | null;
  toReview: IndicatorAdminListItem[] | null;
  /** The approved indicators an admin schedules; null for anyone else. */
  scheduled: IndicatorAdminListItem[] | null;
  /** The submitted updates waiting for an admin's decision; null for anyone else. */
  awaitingDecision: IndicatorAdminListItem[] | null;
  list: IndicatorList | null;
  /** Every other team's indicators, for a publisher whose list holds only their teams'. */
  otherList?: IndicatorList | null;
  /** Whether the user is a publisher in no team, whose account isn't set up correctly. */
  teamless?: boolean;
  /** Something the page the user came from left to tell them. */
  notification?: DashboardNotification | undefined;
}

/** How many of the dashboard's roles the user holds: managing, reviewing, scheduling, the list. */
function roleCount({ underReview, toReview, scheduled, list }: DashboardPageProps) {
  return [underReview, toReview, scheduled, list].filter((role) => role !== null).length;
}

/** The page's h1, which its document title follows; plain "Indicators" without the data. */
export function dashboardHeading(data?: DashboardPageProps): string {
  return data !== undefined && data.list === null && roleCount(data) === 1
    ? 'Indicators under review'
    : 'Indicators';
}

/**
 * The list's tab: Your teams' indicators beside other teams' for a publisher, otherwise Create and
 * edit for someone who may create, or every indicator.
 */
function listTab(list: IndicatorList, beside: boolean) {
  if (beside) return { id: YOUR_TEAMS_TAB, label: "Your teams' indicators" };
  return list.canCreate
    ? { id: CREATE_AND_EDIT_TAB, label: 'Create and edit' }
    : { id: ALL_INDICATORS_TAB, label: 'All indicators' };
}

/**
 * How many tables the user sees: two for an IMRG manager, one for each other role, and a second
 * list for a publisher. More than one puts each on a tab of its own.
 */
function tableCount({
  underReview,
  toReview,
  scheduled,
  awaitingDecision,
  list,
  otherList = null,
}: DashboardPageProps) {
  return (
    (underReview === null ? 0 : 2) +
    [toReview, scheduled, awaitingDecision, list, otherList].filter((table) => table !== null)
      .length
  );
}

/** The list's section, and for a publisher the section of every other team's indicators. */
function listSections(
  list: IndicatorList,
  otherList: IndicatorList | null,
  tabbed: boolean,
  address: DashboardAddress,
  teamless: boolean,
) {
  const tab = listTab(list, otherList !== null);
  const name = (label: string) => (otherList === null ? undefined : label);
  return [
    {
      ...tab,
      content: (
        <IndicatorListSection
          {...list}
          table="list"
          tab={tabbed ? tab.id : undefined}
          address={address}
          name={name(tab.label)}
          teamless={teamless}
        />
      ),
    },
    ...(otherList === null
      ? []
      : [
          {
            id: ALL_OTHER_TAB,
            label: OTHER_LABEL,
            content: (
              <IndicatorListSection
                {...otherList}
                table="other"
                tab={ALL_OTHER_TAB}
                address={address}
                name={OTHER_LABEL}
              />
            ),
          },
        ]),
  ];
}

/**
 * The props every queue table takes: its rows, its sort and where its sort links go, on its tab
 * when the dashboard has several.
 */
function queueProps(
  indicators: IndicatorAdminListItem[],
  table: DashboardTable,
  tab: string,
  tabbed: boolean,
  address: DashboardAddress,
) {
  return {
    indicators,
    sort: address.sorts[table],
    sortHref: sortHrefFor(address, table, tabbed ? tab : undefined),
  };
}

/** An IMRG manager's two sections: the submissions waiting for reviewers, then those in review. */
function underReviewSections(
  { unassigned, assigned }: IndicatorsUnderReview,
  tabbed: boolean,
  address: DashboardAddress,
) {
  return [
    {
      id: 'unassigned',
      label: 'Unassigned indicators',
      content: tableOrNoMatches(
        address.search,
        unassigned,
        <UnassignedTable
          {...queueProps(unassigned, 'unassigned', 'unassigned', tabbed, address)}
        />,
      ),
    },
    {
      id: 'assigned',
      label: 'Assigned indicators',
      content: tableOrNoMatches(
        address.search,
        assigned,
        <AssignedTable {...queueProps(assigned, 'assigned', 'assigned', tabbed, address)} />,
      ),
    },
  ];
}

/**
 * One section for each table the user may see: Unassigned and Assigned indicators for an IMRG
 * manager, Review for an IMRG reviewer, Scheduled indicators and Update decision needed for an
 * admin, then the indicator list.
 */
function dashboardSections(props: DashboardPageProps) {
  const {
    search,
    sorts = {},
    underReview,
    toReview,
    scheduled,
    awaitingDecision,
    list,
    otherList = null,
    teamless = false,
  } = props;
  const tabbed = tableCount(props) > 1;
  const pages: DashboardPages = {
    ...(list === null ? {} : { page: list.page }),
    ...(otherList === null ? {} : { otherPage: otherList.page }),
  };
  const address: DashboardAddress = { search, sorts, pages };

  const sectionsBeforeList = [
    ...(underReview === null ? [] : underReviewSections(underReview, tabbed, address)),
    toReview === null
      ? null
      : {
          id: 'review',
          // Counts only the indicators waiting for the reviewer, not those sent back for changes.
          label: countedLabel(
            'Review',
            toReview.filter(({ draftSubmissionStatus }) => draftSubmissionStatus === 'in_review')
              .length,
          ),
          content: tableOrNoMatches(
            search,
            toReview,
            <ReviewTable {...queueProps(toReview, 'review', 'review', tabbed, address)} />,
          ),
        },
    scheduled === null
      ? null
      : {
          id: 'scheduled',
          label: countedLabel('Scheduled indicators', scheduled.length),
          content: tableOrNoMatches(
            search,
            scheduled,
            <ScheduledTable
              {...queueProps(scheduled, 'scheduled', 'scheduled', tabbed, address)}
            />,
          ),
        },
    awaitingDecision === null
      ? null
      : {
          id: 'update-decision',
          label: countedLabel('Update decision needed', awaitingDecision.length),
          content: tableOrNoMatches(
            search,
            awaitingDecision,
            <AwaitingDecisionTable
              {...queueProps(awaitingDecision, 'decision', 'update-decision', tabbed, address)}
            />,
          ),
        },
  ].filter((section) => section !== null);

  // The lists come last, so a list is on a tab, and its page links keep that tab open, only when
  // other sections come before it or beside it.
  return list === null
    ? sectionsBeforeList
    : [...sectionsBeforeList, ...listSections(list, otherList, tabbed, address, teamless)];
}

/**
 * Shows an IMRG manager the indicators under review, an IMRG reviewer the indicators assigned to
 * them, an admin the indicators waiting to be published and every indicator, and a publisher a
 * page of their teams' indicators and a page of every other team's. Each table gets a tab of its
 * own whenever there is more than one. The search above them narrows every table.
 */
export function DashboardPage(props: DashboardPageProps) {
  const sections = dashboardSections(props);
  const tabbed = sections.length > 1;

  return (
    <GridRow>
      <GridColumn width="full">
        {props.notification === undefined ? null : (
          <NotificationBanner
            disableAutoFocus
            {...(props.notification.type === 'success' ? { type: 'success' } : {})}
          >
            {props.notification.text}
          </NotificationBanner>
        )}
        <h1 className="govuk-heading-xl">{dashboardHeading(props)}</h1>
        <DashboardSearch search={props.search} sorts={props.sorts ?? {}} />
        {tabbed ? <Tabs items={sections} paramKey="tab" /> : sections[0]?.content}
      </GridColumn>
    </GridRow>
  );
}
