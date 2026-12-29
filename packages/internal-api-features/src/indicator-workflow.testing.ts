import { FAKE_USER_IDS, fakeUsers } from '@fphd/auth';
import { canReviewIndicators } from '@fphd/auth/permissions';
import { type Database, schema } from '@fphd/db';
import type { Actor } from '@fphd/db/audit-log';
import { giveVersionBatch } from '@fphd/db/testing';
import type { FlaggableTaskKey } from '@fphd/utils/indicator-task-key';
import { ukDateTime } from '@fphd/utils/uk-time';
import type { UpdateDecision } from '@fphd/utils/update-decision';
import { eq } from 'drizzle-orm';

import {
  type CreatedIndicatorDraft,
  type IndicatorDraftAttributes,
  updateIndicatorDraft,
} from './indicator-draft-repository.ts';
import { createDraftFromPublished } from './indicator-publish-repository.ts';
import {
  ACTOR,
  AS_ACTOR,
  classificationIn,
  newDraft,
  onsSources,
} from './indicator-repository.testing.ts';
import { schedulePublication } from './indicator-scheduling-repository.ts';
import { completeTaskListDraft } from './indicator-task-list.testing.ts';
import type { IndicatorDraftLists } from './indicator-version-lists-repository.ts';
import * as workflow from './indicator-workflow-repository.ts';
import { type ReviewResponse, respondToReview } from './review-response-repository.ts';
import { decideUpdate } from './update-decision-repository.ts';

const { indicatorVersion, topic, uploadBatch } = schema;

/** The fake users with the reviewer role, as the reviewer groups' members would be. */
export const REVIEWER_ROLE_HOLDERS: readonly string[] = fakeUsers
  .filter(canReviewIndicators)
  .map(({ id }) => id);

/** Submits as the repository does, while the fake reviewers hold the role unless told. */
export function submitIndicator(
  db: Database,
  indicatorId: string,
  shown: Date,
  actor: Actor,
  roleHolderIds: readonly string[] = REVIEWER_ROLE_HOLDERS,
) {
  return workflow.submitIndicator(db, indicatorId, shown, roleHolderIds, actor);
}

/** Assigns as the repository does, while the fake reviewers hold the role unless told. */
export function assignReviewers(
  db: Database,
  indicatorId: string,
  assignment: workflow.ReviewerAssignment,
  actor: Actor,
  roleHolderIds: readonly string[] = REVIEWER_ROLE_HOLDERS,
) {
  return workflow.assignReviewers(db, indicatorId, assignment, roleHolderIds, actor);
}

/** The draft's `updatedAt`, as a publisher loading its task list would be shown it. */
export async function draftUpdatedAt(db: Database, versionId: string): Promise<Date> {
  const [row] = await db
    .select({ updatedAt: indicatorVersion.updatedAt })
    .from(indicatorVersion)
    .where(eq(indicatorVersion.id, versionId));
  if (row === undefined) throw new Error(`no version ${versionId}`);
  return row.updatedAt;
}

/**
 * Answers every task on a new draft, data table included, so it may be submitted, and answers
 * its `updatedAt` afterwards. The answers are the task list's complete ones, with the core data's
 * ids for everything a list refers to, and a batch of its own.
 */
export async function completeDraft(
  db: Database,
  { indicatorId, versionId }: CreatedIndicatorDraft,
): Promise<Date> {
  const {
    name: _name,
    ciMethodKind: _ciMethodKind,
    uploadBatchId: _uploadBatchId,
    ageRanges,
    goals,
    topicIds: _topicIds,
    subtopicIds: _subtopicIds,
    classifications: _classifications,
    numeratorSources: _numeratorSources,
    denominatorSources: _denominatorSources,
    ...columns
  } = completeTaskListDraft;
  // The fixture is built on a draft with every column null, so its answers are the rest.
  const answers: IndicatorDraftAttributes = Object.fromEntries(
    Object.entries(columns).filter(([, value]) => value !== null),
  );
  const [[firstTopic], indicatorType, lifeStage, { onsAlone }] = await Promise.all([
    db.select({ id: topic.id }).from(topic).limit(1),
    classificationIn(db, 'indicator_type'),
    classificationIn(db, 'life_stage'),
    onsSources(db),
  ]);
  if (firstTopic === undefined) throw new Error('The core data holds no topic');
  const [batch] = await db
    .insert(uploadBatch)
    .values({
      indicatorId,
      indicatorVersionId: versionId,
      originalFilename: 'complete.csv',
      uploadedBy: ACTOR,
      status: 'processed',
    })
    .returning({ id: uploadBatch.id });
  if (batch === undefined) throw new Error('inserted no batch');
  // The data table can only be confirmed once the draft has a batch.
  await giveVersionBatch(db, versionId, batch.id);

  const saved = await updateIndicatorDraft(
    db,
    indicatorId,
    'tagging',
    answers,
    {
      ageRanges,
      goals,
      topicIds: [firstTopic.id],
      classificationIds: { indicator_type: [indicatorType.id], life_stage: [lifeStage.id] },
      numeratorSources: [onsAlone],
      denominatorSources: [onsAlone],
    },
    AS_ACTOR,
  );
  if (!saved.ok) throw new Error(`completeDraft could not save the draft: ${saved.reason}`);

  return draftUpdatedAt(db, versionId);
}

/** Today's date in the UK, `YYYY-MM-DD`, as an IMRG review date may be. */
export function ukToday(): string {
  const { year, month, day } = ukDateTime(new Date());
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const AS_REVIEWER: Actor = { userId: FAKE_USER_IDS.imrgReviewer, requestId: null };

export const AS_ADMIN: Actor = { userId: FAKE_USER_IDS.admin, requestId: null };

/** The version's publication date, as the confirm page would show it. */
export async function scheduledPublishAtOf(db: Database, versionId: string): Promise<Date> {
  const [row] = await db
    .select({ at: indicatorVersion.scheduledPublishAt })
    .from(indicatorVersion)
    .where(eq(indicatorVersion.id, versionId));
  if (!row?.at) throw new Error(`no publication date on ${versionId}`);
  return row.at;
}

/** A draft sent back for changes, the `updatedAt` its task list shows, and its data table. */
export interface SentBackDraft {
  indicatorId: string;
  versionId: string;
  batchId: string;
  shown: Date;
}

/**
 * A complete new draft, submitted by the repository tests' actor, put in review with the IMRG
 * reviewer, and sent back with the reviewer's response: minor revisions flagging `flags` unless
 * `response` says otherwise.
 */
export async function sentBackDraft(
  db: Database,
  name: string,
  flags: readonly FlaggableTaskKey[],
  response: Partial<ReviewResponse> = {},
): Promise<SentBackDraft> {
  const draft = await newDraft(db, name);
  const submitted = await submitIndicator(
    db,
    draft.indicatorId,
    await completeDraft(db, draft),
    AS_ACTOR,
  );
  if (!submitted.ok) throw new Error(`sentBackDraft could not submit: ${submitted.reason}`);
  await assignReviewers(
    db,
    draft.indicatorId,
    { submissionNumber: 1, previousReviewerIds: [], reviewerIds: [FAKE_USER_IDS.imrgReviewer] },
    { userId: FAKE_USER_IDS.imrgManager, requestId: null },
  );
  const responded = await respondToReview(
    db,
    draft.indicatorId,
    {
      submissionNumber: 1,
      kind: 'minor_revisions',
      imrgReviewedOn: ukToday(),
      clarificationRequest: null,
      flags: flags.map((task) => ({ task, notes: `Revise ${task}` })),
      ...response,
    },
    AS_REVIEWER,
  );
  if (!responded.ok) throw new Error(`sentBackDraft could not respond: ${responded.reason}`);
  const [row] = await db
    .select({ batchId: indicatorVersion.uploadBatchId })
    .from(indicatorVersion)
    .where(eq(indicatorVersion.id, draft.versionId));
  if (!row?.batchId) throw new Error(`sentBackDraft found no data table on ${draft.versionId}`);
  return {
    ...draft,
    batchId: row.batchId,
    shown: await draftUpdatedAt(db, draft.versionId),
  };
}

/**
 * A complete new draft IMRG approved, then scheduled by an admin confirming its publication date
 * as it stands. The reviewer stays assigned to the approved submission.
 */
export async function scheduledDraft(db: Database, name: string): Promise<SentBackDraft> {
  const draft = await sentBackDraft(db, name, [], { kind: 'approved' });
  const at = await scheduledPublishAtOf(db, draft.versionId);
  const scheduled = await schedulePublication(
    db,
    draft.indicatorId,
    { scheduledPublishAt: at, shownScheduledPublishAt: at },
    AS_ADMIN,
  );
  if (!scheduled.ok) throw new Error(`scheduledDraft could not schedule: ${scheduled.reason}`);
  return draft;
}

/** A live indicator's update: the draft opened from it, and the published version beside it. */
export interface OpenedUpdate extends CreatedIndicatorDraft {
  publishedId: string;
}

/**
 * A complete new draft published as it stands, without going through review, and an update
 * opened from it by the repository tests' actor. The update still answers every task as the
 * published version does, and has no publishing date or update summary of its own yet.
 */
export async function openedUpdate(db: Database, name: string): Promise<OpenedUpdate> {
  const created = await newDraft(db, name);
  await completeDraft(db, created);
  await db
    .update(indicatorVersion)
    .set({ status: 'published', isLocked: true, publishedAt: new Date('2026-01-01T00:00:00Z') })
    .where(eq(indicatorVersion.id, created.versionId));
  const opened = await createDraftFromPublished(db, created.indicatorId, AS_ACTOR);
  if (!opened.ok) throw new Error(`openedUpdate could not open a draft: ${opened.reason}`);
  return { ...created, versionId: opened.versionId, publishedId: created.versionId };
}

/**
 * Gives an update its publishing date, summary and QA check, with `answers` and `lists` saved over
 * the published version's, and returns the `updatedAt` its task list would show. `answers` may give
 * the update a summary of its own.
 */
export async function answerUpdate(
  db: Database,
  { indicatorId, versionId }: Pick<CreatedIndicatorDraft, 'indicatorId' | 'versionId'>,
  answers: IndicatorDraftAttributes,
  lists: IndicatorDraftLists = {},
): Promise<Date> {
  const saved = await updateIndicatorDraft(
    db,
    indicatorId,
    'update-summary',
    {
      scheduledPublishAt: new Date('2030-06-01T08:30:00Z'),
      updateSummary: 'Changed the polarity.',
      qaConfirmed: true,
      ...answers,
    },
    lists,
    AS_ACTOR,
  );
  if (!saved.ok) throw new Error(`answerUpdate could not save: ${saved.reason}`);
  return draftUpdatedAt(db, versionId);
}

/** An update that changes the polarity, submitted by the repository tests' actor. */
export async function submittedUpdate(db: Database, name: string): Promise<OpenedUpdate> {
  const update = await openedUpdate(db, name);
  const shown = await answerUpdate(db, update, { polarity: 'no-polarity' });
  const submitted = await submitIndicator(db, update.indicatorId, shown, AS_ACTOR);
  if (!submitted.ok) throw new Error(`submittedUpdate could not submit: ${submitted.reason}`);
  return update;
}

/**
 * An update that changes the polarity, submitted by the repository tests' actor, sent to IMRG by
 * an admin and in review with the IMRG reviewer assigned.
 */
export async function updateInReview(db: Database, name: string): Promise<OpenedUpdate> {
  const update = await submittedUpdate(db, name);
  const decided = await decideUpdate(
    db,
    update.indicatorId,
    { submissionNumber: 1, decision: 'imrg_review' },
    AS_ADMIN,
  );
  if (!decided.ok) throw new Error(`updateInReview could not send to IMRG: ${decided.reason}`);
  const assigned = await assignReviewers(
    db,
    update.indicatorId,
    { submissionNumber: 1, previousReviewerIds: [], reviewerIds: [FAKE_USER_IDS.imrgReviewer] },
    { userId: FAKE_USER_IDS.imrgManager, requestId: null },
  );
  if (!assigned.ok) throw new Error(`updateInReview could not assign: ${assigned.reason}`);
  return update;
}

/** The core team's decisions that lead to an update's publication. */
export type PublishingDecision = Exclude<UpdateDecision, 'request_revisions'>;

/**
 * An update that changes the polarity, and `answers` besides, submitted by the repository tests'
 * actor and approved for publishing. A publish decision approves it outright. IMRG review sends
 * it to the IMRG reviewer, who approves it.
 */
async function approvedUpdate(
  db: Database,
  name: string,
  decision: PublishingDecision,
  answers: IndicatorDraftAttributes = {},
): Promise<OpenedUpdate> {
  const update = await openedUpdate(db, name);
  const shown = await answerUpdate(db, update, { polarity: 'no-polarity', ...answers });
  const submitted = await submitIndicator(db, update.indicatorId, shown, AS_ACTOR);
  if (!submitted.ok) throw new Error(`approvedUpdate could not submit: ${submitted.reason}`);
  const decided = await decideUpdate(
    db,
    update.indicatorId,
    { submissionNumber: 1, decision },
    AS_ADMIN,
  );
  if (!decided.ok) throw new Error(`approvedUpdate could not decide: ${decided.reason}`);
  if (decision !== 'imrg_review') return update;

  const assigned = await assignReviewers(
    db,
    update.indicatorId,
    { submissionNumber: 1, previousReviewerIds: [], reviewerIds: [FAKE_USER_IDS.imrgReviewer] },
    { userId: FAKE_USER_IDS.imrgManager, requestId: null },
  );
  if (!assigned.ok) throw new Error(`approvedUpdate could not assign: ${assigned.reason}`);
  const approved = await respondToReview(
    db,
    update.indicatorId,
    {
      submissionNumber: 1,
      kind: 'approved',
      imrgReviewedOn: null,
      clarificationRequest: null,
      flags: [],
    },
    AS_REVIEWER,
  );
  if (!approved.ok) throw new Error(`approvedUpdate could not approve: ${approved.reason}`);
  return update;
}

/**
 * An approved update, scheduled by an admin confirming its publication date as it stands.
 */
export async function scheduledUpdate(
  db: Database,
  name: string,
  decision: PublishingDecision,
  answers: IndicatorDraftAttributes = {},
): Promise<OpenedUpdate> {
  const update = await approvedUpdate(db, name, decision, answers);
  const at = await scheduledPublishAtOf(db, update.versionId);
  const scheduled = await schedulePublication(
    db,
    update.indicatorId,
    { scheduledPublishAt: at, shownScheduledPublishAt: at },
    AS_ADMIN,
  );
  if (!scheduled.ok) throw new Error(`scheduledUpdate could not schedule: ${scheduled.reason}`);
  return update;
}
