import { schema } from '@fphd/db';
import {
  type AnyColumn,
  and,
  asc,
  desc,
  eq,
  exists,
  max,
  ne,
  not,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias, QueryBuilder } from 'drizzle-orm/pg-core';

import type {
  DraftResponse,
  DraftReviewer,
  DraftStatus,
  DraftSubmissionStatus,
  IndicatorStatus,
  ReviewResponseKind,
  UpdateDecision,
} from './contract.ts';

const {
  appUser,
  currentPublishedVersion,
  indicator,
  indicatorVersion,
  indicatorVersionSubmission,
  indicatorVersionSubmissionFlag,
  indicatorVersionSubmissionResponse,
  indicatorVersionSubmissionReviewer,
  isUnpublished,
} = schema;

export { hasSqlState, type Transaction, violatesConstraint } from '@fphd/internal-workflow';

export const UNIQUE_VIOLATION = '23505';
// The slug exclusion constraint: another indicator already holds the slug this name yields.
export const EXCLUSION_VIOLATION = '23P01';

/**
 * The draft is the indicator's unpublished version, a draft or a scheduled one: the `draft*`
 * names below mean that version. The one-unpublished index makes the draft join one row, and
 * currentPublishedVersion is one row per indicator, so an indicator's draft and published versions
 * can be read side by side. The view names the published version; its columns come from the
 * version table by id.
 */
export const draftVersion = alias(indicatorVersion, 'draft_version');
export const publishedVersion = alias(indicatorVersion, 'published_version');
const firstVersion = alias(indicatorVersion, 'first_version');

export const draftJoin = and(
  eq(draftVersion.indicatorId, indicator.id),
  isUnpublished(draftVersion.status),
);
export const publishedJoin = eq(currentPublishedVersion.indicatorId, indicator.id);
export const publishedVersionJoin = eq(publishedVersion.id, currentPublishedVersion.id);

// The draft is what a publisher is working on, so it names the indicator while it exists.
export const currentName = sql<string>`coalesce(${draftVersion.name}, ${publishedVersion.name})`;
// greatest() ignores nulls, so an indicator with only one version still reports its date.
// mapWith, because a bare sql fragment arrives as the driver's string, not a Date.
export const latestUpdatedAt =
  sql`greatest(${draftVersion.updatedAt}, ${publishedVersion.updatedAt})`.mapWith(
    indicatorVersion.updatedAt,
  );
// Who made the edit latestUpdatedAt dates: the draft's editor on a tie, as it is the newer work.
export const latestUpdatedBy = sql<string | null>`case
  when ${publishedVersion.updatedAt} is null or ${draftVersion.updatedAt} >= ${publishedVersion.updatedAt}
  then ${draftVersion.updatedBy} else ${publishedVersion.updatedBy} end`;
// Both statuses are read from the versions as SQL, so a filter or sort on either is a WHERE clause.
export const indicatorStatus = sql<IndicatorStatus>`case when ${currentPublishedVersion.id} is not null then 'live' else 'new' end`;
// The draft join fixes the statuses it matches, which narrows the column from the version enum.
export const draftStatus = sql<DraftStatus | null>`${draftVersion.status}`;
export const draftLocked = sql<boolean>`coalesce(${draftVersion.isLocked}, false)`;
const latestDraftSubmission = new QueryBuilder({ casing: 'snake_case' })
  .select({ status: indicatorVersionSubmission.status })
  .from(indicatorVersionSubmission)
  .where(eq(indicatorVersionSubmission.indicatorVersionId, draftVersion.id))
  .orderBy(desc(indicatorVersionSubmission.number))
  .limit(1);
// A subquery, so a select list sorted and limited runs it for the rows it returns alone.
export const draftSubmissionStatus = sql<DraftSubmissionStatus | null>`(${latestDraftSubmission})`;
const latestDraftUpdateDecision = new QueryBuilder({ casing: 'snake_case' })
  .select({ updateDecision: indicatorVersionSubmission.updateDecision })
  .from(indicatorVersionSubmission)
  .where(eq(indicatorVersionSubmission.indicatorVersionId, draftVersion.id))
  .orderBy(desc(indicatorVersionSubmission.number))
  .limit(1);
// The core team's decision on the draft's latest submission, which only an update has.
export const draftUpdateDecision = sql<UpdateDecision | null>`(${latestDraftUpdateDecision})`;
const latestDraftSubmissionNumber = new QueryBuilder({ casing: 'snake_case' })
  .select({ number: max(indicatorVersionSubmission.number) })
  .from(indicatorVersionSubmission)
  .where(eq(indicatorVersionSubmission.indicatorVersionId, draftVersion.id));
export const draftSubmissionNumber = sql<number | null>`(${latestDraftSubmissionNumber})`;
/**
 * Whether every submission of the version was withdrawn, as none is for a version never
 * submitted. The latest submission alone does not say so, because a draft sent back for changes
 * can be resubmitted and then withdrawn.
 */
export function submissionsWithdrawn(versionId: AnyColumn): SQL<boolean> {
  return sql<boolean>`${not(
    exists(
      new QueryBuilder({ casing: 'snake_case' })
        .select({ one: sql`1` })
        .from(indicatorVersionSubmission)
        .where(
          and(
            eq(indicatorVersionSubmission.indicatorVersionId, versionId),
            ne(indicatorVersionSubmission.status, 'withdrawn'),
          ),
        ),
    ),
  )}`;
}
const latestDraftSubmittedAt = new QueryBuilder({ casing: 'snake_case' })
  .select({ submittedAt: indicatorVersionSubmission.submittedAt })
  .from(indicatorVersionSubmission)
  .where(eq(indicatorVersionSubmission.indicatorVersionId, draftVersion.id))
  .orderBy(desc(indicatorVersionSubmission.number))
  .limit(1);
export const draftSubmittedAt = sql`(${latestDraftSubmittedAt})`.mapWith(
  indicatorVersionSubmission.submittedAt,
);
const firstDraftSubmittedAt = new QueryBuilder({ casing: 'snake_case' })
  .select({ submittedAt: indicatorVersionSubmission.submittedAt })
  .from(indicatorVersionSubmission)
  .where(
    and(
      eq(indicatorVersionSubmission.indicatorVersionId, draftVersion.id),
      eq(indicatorVersionSubmission.number, 1),
    ),
  );
export const draftFirstSubmittedAt = sql`(${firstDraftSubmittedAt})`.mapWith(
  indicatorVersionSubmission.submittedAt,
);
const latestDraftSubmissionId = new QueryBuilder({ casing: 'snake_case' })
  .select({ id: indicatorVersionSubmission.id })
  .from(indicatorVersionSubmission)
  .where(eq(indicatorVersionSubmission.indicatorVersionId, draftVersion.id))
  .orderBy(desc(indicatorVersionSubmission.number))
  .limit(1);
export const draftSubmissionId = sql<string | null>`(${latestDraftSubmissionId})`;
const latestDraftResponse = new QueryBuilder({ casing: 'snake_case' })
  .select({ kind: indicatorVersionSubmissionResponse.kind })
  .from(indicatorVersionSubmissionResponse)
  .where(eq(indicatorVersionSubmissionResponse.submissionId, draftSubmissionId))
  .orderBy(desc(indicatorVersionSubmissionResponse.respondedAt))
  .limit(1);
// What the latest response to the draft's latest submission said, which names its label.
export const draftResponseKind = sql<ReviewResponseKind | null>`(${latestDraftResponse})`;
// The latest response with how many tasks it flagged, which words the publisher's next step.
export const draftResponse = sql<DraftResponse | null>`(
  select json_build_object(
    'kind', ${indicatorVersionSubmissionResponse.kind},
    'flaggedTaskCount', (
      select count(*) from ${indicatorVersionSubmissionFlag}
      where ${indicatorVersionSubmissionFlag.responseId} = ${indicatorVersionSubmissionResponse.id}
    )
  )
  from ${indicatorVersionSubmissionResponse}
  where ${indicatorVersionSubmissionResponse.submissionId} = ${draftSubmissionId}
  order by ${indicatorVersionSubmissionResponse.respondedAt} desc
  limit 1
)`;
export const draftReviewers = sql<DraftReviewer[]>`coalesce((
  select json_agg(json_build_object('id', ${appUser.id}, 'name', ${appUser.displayName})
    order by ${appUser.displayName}, ${appUser.id})
  from ${indicatorVersionSubmissionReviewer}
  join ${appUser} on ${appUser.id} = ${indicatorVersionSubmissionReviewer.reviewerId}
  where ${indicatorVersionSubmissionReviewer.submissionId} = ${draftSubmissionId}
), '[]'::json)`;
// The name of the draft's first reviewer, in the order the dashboard lists them, which sorts the
// Assigned reviewers column. Null until reviewers are assigned.
export const draftFirstReviewerName = sql<string | null>`(
  select ${appUser.displayName}
  from ${indicatorVersionSubmissionReviewer}
  join ${appUser} on ${appUser.id} = ${indicatorVersionSubmissionReviewer.reviewerId}
  where ${indicatorVersionSubmissionReviewer.submissionId} = ${draftSubmissionId}
  order by ${appUser.displayName}, ${appUser.id}
  limit 1
)`;
const firstVersionCreator = new QueryBuilder({ casing: 'snake_case' })
  .select({ createdBy: firstVersion.createdBy })
  .from(firstVersion)
  .where(eq(firstVersion.indicatorId, indicator.id))
  .orderBy(asc(firstVersion.createdAt), asc(firstVersion.id))
  .limit(1);
// Who wrote the indicator's first version, whatever has happened to it since: its creator.
export const indicatorCreatedBy = sql<string | null>`(${firstVersionCreator})`;
