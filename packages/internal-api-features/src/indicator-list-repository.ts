import type { IndicatorListScope } from '@fphd/auth/permissions';
import { type Database, escapeLike, schema } from '@fphd/db';
import {
  type AnyColumn,
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type {
  DraftResponse,
  DraftReviewer,
  DraftStatus,
  DraftSubmissionStatus,
  IndicatorSort,
  IndicatorSortColumn,
  IndicatorStatus,
  PublishingState,
  PublishingStatusKey,
  ReviewResponseKind,
  UpdateDecision,
} from './contract.ts';
import { PUBLISHING_STATUS_LABELS, publishingStatusLabel } from './contract.ts';
import {
  currentName,
  draftFirstReviewerName,
  draftFirstSubmittedAt,
  draftJoin,
  draftLocked,
  draftResponse,
  draftResponseKind,
  draftReviewers,
  draftStatus,
  draftSubmissionId,
  draftSubmissionNumber,
  draftSubmissionStatus,
  draftSubmittedAt,
  draftUpdateDecision,
  draftVersion,
  indicatorCreatedBy,
  indicatorStatus,
  latestUpdatedAt,
  latestUpdatedBy,
  publishedJoin,
  publishedVersion,
  publishedVersionJoin,
  submissionsWithdrawn,
} from './indicator-repository-fragments.ts';

const {
  appUser,
  currentPublishedVersion,
  indicator,
  indicatorVersionSubmission,
  indicatorVersionSubmissionResponse,
  indicatorVersionSubmissionReviewer,
  team,
} = schema;

const creator = alias(appUser, 'creator');
const lastEditor = alias(appUser, 'last_editor');

export interface IndicatorAdminRow {
  id: string;
  name: string;
  teamId: string;
  updatedAt: Date;
  indicatorStatus: IndicatorStatus;
  draftStatus: DraftStatus | null;
  draftLocked: boolean;
  draftSubmissionStatus: DraftSubmissionStatus | null;
  draftResponseKind: ReviewResponseKind | null;
  draftUpdateDecision: UpdateDecision | null;
  draftReviewers: DraftReviewer[];
}

/** A row of the dashboard, which names the team and the people as well as their ids. */
export interface IndicatorAdminListRow extends IndicatorAdminRow {
  teamName: string;
  createdBy: string | null;
  lastEditedBy: string | null;
  /** When the draft asks to be published; null with no draft, or before a date is entered. */
  draftScheduledPublishAt: Date | null;
  /** Whether the draft has a fast-track reason, which only a fast-tracked draft has. */
  draftFastTracked: boolean;
  /** When the version now live was published; null while the indicator is new. */
  publishedAt: Date | null;
}

export interface IndicatorAdminRows {
  indicators: IndicatorAdminListRow[];
  total: number;
}

/** The submissions an IMRG manager works through, by whether reviewers are assigned. */
export interface IndicatorsUnderReviewRows {
  unassigned: IndicatorAdminListRow[];
  assigned: IndicatorAdminListRow[];
}

export interface IndicatorAdminDetailRow extends IndicatorAdminRow {
  shortId: number;
  /** The number of the draft's latest submission, null until the draft is first submitted. */
  draftSubmissionNumber: number | null;
  /** The published version's slug, and so its public address; null while none is published. */
  publishedSlug: string | null;
  /** When the draft asks to be published; null with no draft or no answer yet. */
  draftScheduledPublishAt: Date | null;
  /** Why the publisher asks for the draft to be fast-tracked; null when it is not. */
  draftFastTrackReason: string | null;
  /** When the draft was first submitted; null until it is. */
  draftFirstSubmittedAt: Date | null;
  /** The latest response to the draft's latest submission; null until a reviewer responds. */
  draftResponse: DraftResponse | null;
  /** When the draft was last edited; null with no draft. */
  draftUpdatedAt: Date | null;
  /** Whether every submission of the draft was withdrawn, as none is while it has none. */
  draftSubmissionsWithdrawn: boolean;
}

function scopeCondition(scope: IndicatorListScope): SQL | undefined {
  if (!scope.all) return inArray(indicator.teamId, [...scope.teamIds]);
  const except = scope.exceptTeamIds ?? [];
  return except.length === 0 ? undefined : notInArray(indicator.teamId, [...except]);
}

function inNoTeams(scope: IndicatorListScope): boolean {
  return !scope.all && scope.teamIds.length === 0;
}

/** The display name of whoever wrote the indicator's first version. */
function createdByName(db: Database) {
  return sql<string | null>`(${db
    .select({ name: creator.displayName })
    .from(creator)
    .where(eq(creator.id, indicatorCreatedBy))})`;
}

/**
 * Each word of the search must appear in the indicator's name or its creator's name, ignoring
 * case and in any order. A LIKE wildcard the user types is matched as the character itself.
 * Without a search there is no condition. The condition reads the draft and published versions,
 * so the query it goes in must join them.
 */
function searchCondition(db: Database, search: string | undefined): SQL | undefined {
  if (search === undefined) return undefined;

  const createdBy = createdByName(db);
  const words = search.split(/\s+/).map(escapeLike);

  return and(
    ...words.map((word) => or(ilike(currentName, `%${word}%`), ilike(createdBy, `%${word}%`))),
  );
}

/**
 * The date the dashboard shows in its Publishing date column: the date the draft asks for, or with
 * none, when the version now live was published. Null for a new indicator with no date yet.
 */
const publishingDate = sql`coalesce(${draftVersion.scheduledPublishAt}, ${publishedVersion.publishedAt})`;

/** The SQL of each column the publishing status is worked out from. */
export type PublishingStateSql = Record<keyof PublishingState, SQL | AnyColumn>;

/**
 * The publishing status label the dashboard shows, worked out in SQL so a list can be sorted by
 * it. It follows `publishingStatus` from the contract case by case, and takes its wording from
 * there. Its integration test checks the two agree for every state. Null for a new indicator with
 * no draft, which has no status.
 */
export function publishingStatusLabelSql({
  indicatorStatus: indicatorIs,
  draftStatus: draftIs,
  draftSubmissionStatus: submissionIs,
  draftResponseKind: responseIs,
  draftUpdateDecision: decisionIs,
}: PublishingStateSql): SQL<string | null> {
  const live = sql`${indicatorIs} = 'live'`;
  const changesRequested = sql`${submissionIs} = 'changes_requested'`;
  const key = sql`case
    when ${draftIs} is null then case when ${live} then 'published' end
    when ${live} and ${draftIs} = 'draft' and ${changesRequested} then 'updateSentBack'
    when ${draftIs} = 'scheduled' then 'scheduled'
    when ${live} and ${submissionIs} = 'submitted' and ${decisionIs} is null then 'pendingDecision'
    when ${changesRequested} and ${responseIs} = 'pre_imrg_feedback' then 'revisionsAdvised'
    when ${changesRequested} and ${responseIs} = 'minor_revisions' then 'minorRevisions'
    when ${changesRequested} and ${responseIs} = 'major_revisions' then 'majorRevisions'
    when ${submissionIs} in ('submitted', 'in_review') then 'pendingReview'
    when ${submissionIs} = 'approved' then 'pendingScheduling'
    else 'incomplete'
  end`;
  const labels = (Object.keys(PUBLISHING_STATUS_LABELS) as PublishingStatusKey[]).map(
    (status) =>
      sql`when ${status}::text then case when ${live} then ${publishingStatusLabel(status, true)}::text else ${publishingStatusLabel(status, false)}::text end`,
  );
  return sql<string | null>`case ${key} ${sql.join(labels, sql` `)} end`;
}

/**
 * The publishing status label of each row, to sort by. The label reads the draft's latest
 * submission and that submission's latest response several times over, so each is looked up once
 * here, in a lateral join, rather than through the select list's subqueries.
 */
const publishingStatusSortLabel = sql`(
  select ${publishingStatusLabelSql({
    indicatorStatus,
    draftStatus,
    draftSubmissionStatus: sql.raw('latest_submission.status'),
    draftResponseKind: sql.raw('latest_response.kind'),
    draftUpdateDecision: sql.raw('latest_submission.update_decision'),
  })}
  from (values (1)) as one_row (one)
  left join lateral (
    select
      ${indicatorVersionSubmission.id} as id,
      ${indicatorVersionSubmission.status} as status,
      ${indicatorVersionSubmission.updateDecision} as update_decision
    from ${indicatorVersionSubmission}
    where ${indicatorVersionSubmission.indicatorVersionId} = ${draftVersion.id}
    order by ${indicatorVersionSubmission.number} desc
    limit 1
  ) as latest_submission on true
  left join lateral (
    select ${indicatorVersionSubmissionResponse.kind} as kind
    from ${indicatorVersionSubmissionResponse}
    where ${indicatorVersionSubmissionResponse.submissionId} = latest_submission.id
    order by ${indicatorVersionSubmissionResponse.respondedAt} desc
    limit 1
  ) as latest_response on true
)`;

/**
 * What each sortable column sorts by. The select list's subqueries, such as the creator, run for
 * the rows returned alone. A sort by the creator, the publishing status or the first reviewer
 * runs its lookup for every row in the list before the limit, because Postgres needs each row's
 * value to sort them.
 */
function sortExpression(db: Database, column: IndicatorSortColumn): SQL {
  const expressions: Record<IndicatorSortColumn, SQL | AnyColumn> = {
    name: currentName,
    team: team.name,
    creator: createdByName(db),
    edited: latestUpdatedAt,
    editor: lastEditor.displayName,
    pubdate: publishingDate,
    status: indicatorStatus,
    pubstatus: publishingStatusSortLabel,
    reviewer: draftFirstReviewerName,
  };
  return sql`${expressions[column]}`;
}

/**
 * A list's order: the sort the user chose, if any, then the list's own order to break ties. Rows
 * with nothing to sort by, such as a new indicator with no publishing date, come last whichever
 * way the list is sorted.
 */
function listOrder(db: Database, sort: IndicatorSort | undefined, ownOrder: SQL[]): SQL[] {
  if (sort === undefined) return ownOrder;
  const expression = sortExpression(db, sort.column);
  const sorted = sort.descending
    ? sql`${expression} desc nulls last`
    : sql`${expression} asc nulls last`;
  return [sorted, ...ownOrder];
}

/**
 * The dashboard's rows, unfiltered and unsorted. The team and the people are joined into the
 * same query. The creator and the draft's submission details are select-list subqueries, which
 * Postgres runs after the sort and limit, for the rows returned alone. `sortExpression` says
 * which sorts read them for every row.
 */
function listRowsQuery(db: Database) {
  return db
    .select({
      id: indicator.id,
      name: currentName,
      teamId: indicator.teamId,
      teamName: team.name,
      createdBy: createdByName(db),
      updatedAt: latestUpdatedAt,
      lastEditedBy: lastEditor.displayName,
      indicatorStatus,
      draftStatus,
      draftLocked,
      draftSubmissionStatus,
      draftResponseKind,
      draftUpdateDecision,
      draftReviewers,
      draftScheduledPublishAt: draftVersion.scheduledPublishAt,
      draftFastTracked: sql<boolean>`${draftVersion.fastTrackReason} is not null`,
      publishedAt: publishedVersion.publishedAt,
    })
    .from(indicator)
    .leftJoin(draftVersion, draftJoin)
    .leftJoin(currentPublishedVersion, publishedJoin)
    .leftJoin(publishedVersion, publishedVersionJoin)
    .innerJoin(team, eq(team.id, indicator.teamId))
    .leftJoin(lastEditor, eq(lastEditor.id, latestUpdatedBy));
}

/**
 * How many indicators in scope match the search. Without a search the count reads the indicator
 * table alone. A search matches on the current name, so the count then joins the versions too.
 */
function countQuery(db: Database, inScope: SQL | undefined, search: string | undefined) {
  if (search === undefined) return db.select({ total: count() }).from(indicator).where(inScope);

  return db
    .select({ total: count() })
    .from(indicator)
    .leftJoin(draftVersion, draftJoin)
    .leftJoin(currentPublishedVersion, publishedJoin)
    .leftJoin(publishedVersion, publishedVersionJoin)
    .where(and(inScope, searchCondition(db, search)));
}

/**
 * The indicators in scope whatever their status, in the sort given or newest edit first; the id
 * breaks any remaining tie. A page costs two queries, this and its count, however many rows it
 * shows.
 */
export async function listIndicatorsPage(
  db: Database,
  page: number,
  pageSize: number,
  scope: IndicatorListScope,
  search?: string,
  sort?: IndicatorSort,
): Promise<IndicatorAdminRows> {
  if (inNoTeams(scope)) return { indicators: [], total: 0 };

  const inScope = scopeCondition(scope);
  const [indicators, [counted]] = await Promise.all([
    listRowsQuery(db)
      .where(and(inScope, searchCondition(db, search)))
      .orderBy(...listOrder(db, sort, [desc(latestUpdatedAt), asc(currentName), asc(indicator.id)]))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    countQuery(db, inScope, search),
  ]);

  return { indicators, total: counted?.total ?? 0 };
}

// A submitted update waits for the core team's decision, which may never send it to IMRG.
const awaitsUpdateDecision = sql`(${indicatorStatus} = 'live' and ${draftSubmissionStatus} = 'submitted' and ${draftUpdateDecision} is null)`;

// IMRG reviews a new indicator, and an update only once the core team sends it there. An update
// the core team sent back for revisions or approved itself never reaches IMRG.
const forImrg = sql`(${indicatorStatus} = 'new' or ${draftUpdateDecision} = 'imrg_review')`;

/** The sorts of an IMRG manager's two lists; a list left out keeps its own order. */
export interface IndicatorsUnderReviewSorts {
  unassigned?: IndicatorSort | undefined;
  assigned?: IndicatorSort | undefined;
}

/** The statuses of a submission an IMRG manager has assigned reviewers to. */
const ASSIGNED_STATUSES: DraftSubmissionStatus[] = ['in_review', 'changes_requested', 'approved'];

/**
 * The indicators in scope whose draft's latest submission waits for reviewers, is in review, or
 * was answered with changes requested or approval. Each list is in its own sort, or oldest
 * submission first, as a queue; the id breaks a tie. An answered submission stays with the
 * reviewers who answered it. An update is left out unless the core team sent it to IMRG.
 */
export async function listIndicatorsUnderReview(
  db: Database,
  scope: IndicatorListScope,
  search?: string,
  sorts: IndicatorsUnderReviewSorts = {},
): Promise<IndicatorsUnderReviewRows> {
  if (inNoTeams(scope)) return { unassigned: [], assigned: [] };

  const submissions = (statuses: DraftSubmissionStatus[], sort?: IndicatorSort) =>
    listRowsQuery(db)
      .where(
        and(
          scopeCondition(scope),
          inArray(draftSubmissionStatus, statuses),
          forImrg,
          searchCondition(db, search),
        ),
      )
      .orderBy(...listOrder(db, sort, [asc(draftSubmittedAt), asc(indicator.id)]));

  // In their own order the two lists come from one query, split by status. A sorted list needs a
  // query of its own, so each list is then read apart.
  if (sorts.unassigned === undefined && sorts.assigned === undefined) {
    const rows = await submissions(['submitted', ...ASSIGNED_STATUSES]);
    return {
      unassigned: rows.filter((row) => row.draftSubmissionStatus === 'submitted'),
      assigned: rows.filter((row) => row.draftSubmissionStatus !== 'submitted'),
    };
  }

  const [unassigned, assigned] = await Promise.all([
    submissions(['submitted'], sorts.unassigned),
    submissions(ASSIGNED_STATUSES, sorts.assigned),
  ]);

  return { unassigned, assigned };
}

/**
 * The live indicators in scope whose submitted update waits for the core team's decision, in the
 * sort given or oldest submission first, as a queue; the id breaks a tie.
 */
export async function listUpdatesAwaitingDecision(
  db: Database,
  scope: IndicatorListScope,
  search?: string,
  sort?: IndicatorSort,
): Promise<IndicatorAdminListRow[]> {
  if (inNoTeams(scope)) return [];

  return listRowsQuery(db)
    .where(and(scopeCondition(scope), awaitsUpdateDecision, searchCondition(db, search)))
    .orderBy(...listOrder(db, sort, [asc(draftSubmittedAt), asc(indicator.id)]));
}

/**
 * The indicators whose draft's latest submission is in review or sent back for changes, with
 * `reviewerId` among its reviewers, in the sort given or oldest submission first, with the
 * indicator id breaking ties.
 */
export async function listIndicatorsToReview(
  db: Database,
  reviewerId: string,
  search?: string,
  sort?: IndicatorSort,
): Promise<IndicatorAdminListRow[]> {
  const assignedSubmissionIds = db
    .select({ id: indicatorVersionSubmissionReviewer.submissionId })
    .from(indicatorVersionSubmissionReviewer)
    .where(eq(indicatorVersionSubmissionReviewer.reviewerId, reviewerId));

  return listRowsQuery(db)
    .where(
      and(
        inArray(draftSubmissionStatus, ['in_review', 'changes_requested']),
        inArray(draftSubmissionId, assignedSubmissionIds),
        searchCondition(db, search),
      ),
    )
    .orderBy(...listOrder(db, sort, [asc(draftSubmittedAt), asc(indicator.id)]));
}

/**
 * The indicators in scope whose draft's latest submission is approved, waiting for an admin to
 * confirm the publication date or for the date to come, in the sort given or soonest date first;
 * the id breaks ties.
 */
export async function listIndicatorsScheduled(
  db: Database,
  scope: IndicatorListScope,
  search?: string,
  sort?: IndicatorSort,
): Promise<IndicatorAdminListRow[]> {
  if (inNoTeams(scope)) return [];

  return listRowsQuery(db)
    .where(
      and(
        scopeCondition(scope),
        eq(draftSubmissionStatus, 'approved'),
        searchCondition(db, search),
      ),
    )
    .orderBy(...listOrder(db, sort, [asc(draftVersion.scheduledPublishAt), asc(indicator.id)]));
}

/** One indicator by its row id, whatever its status. */
export async function getIndicatorById(
  db: Database,
  id: string,
): Promise<IndicatorAdminDetailRow | undefined> {
  const rows = await db
    .select({
      id: indicator.id,
      shortId: indicator.shortId,
      name: currentName,
      teamId: indicator.teamId,
      publishedSlug: publishedVersion.slug,
      updatedAt: latestUpdatedAt,
      indicatorStatus,
      draftStatus,
      draftLocked,
      draftSubmissionStatus,
      draftSubmissionNumber,
      draftResponseKind,
      draftUpdateDecision,
      draftReviewers,
      draftScheduledPublishAt: draftVersion.scheduledPublishAt,
      draftFastTrackReason: draftVersion.fastTrackReason,
      draftFirstSubmittedAt,
      draftResponse,
      draftUpdatedAt: draftVersion.updatedAt,
      draftSubmissionsWithdrawn: submissionsWithdrawn(draftVersion.id),
    })
    .from(indicator)
    .leftJoin(draftVersion, draftJoin)
    .leftJoin(currentPublishedVersion, publishedJoin)
    .leftJoin(publishedVersion, publishedVersionJoin)
    .where(eq(indicator.id, id));

  return rows[0];
}

/** What the access checks read of an indicator: its team and its draft's current reviewers. */
export interface IndicatorAccessRow {
  teamId: string;
  draftReviewers: DraftReviewer[];
}

/** The indicator's access row in one small statement, or undefined when there is none. */
export async function findIndicatorAccess(
  db: Database,
  id: string,
): Promise<IndicatorAccessRow | undefined> {
  const [row] = await db
    .select({ teamId: indicator.teamId, draftReviewers })
    .from(indicator)
    .leftJoin(draftVersion, draftJoin)
    .where(eq(indicator.id, id));

  return row;
}
