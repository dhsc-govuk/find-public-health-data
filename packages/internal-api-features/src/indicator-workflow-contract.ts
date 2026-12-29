import { z } from '@fphd/config/zod';
import { INDICATOR_TASK_KEYS } from '@fphd/utils/indicator-task-key';

import { indicatorActionsSchema, indicatorAdminDetailSchema } from './indicator-contract.ts';
import { flaggableTaskKeySchema } from './review-response-contract.ts';
import { revisionKindSchema } from './revision-response-contract.ts';

/** Where one task on an indicator's task list stands; only the data table is ever in progress. */
export const indicatorTaskStatusSchema = z.enum(['not_started', 'in_progress', 'completed']);

/** The tasks the API judges: the name, the data table and each section. */
export const indicatorTaskKeySchema = z.enum(INDICATOR_TASK_KEYS);

export const indicatorTaskStatusesSchema = z.record(
  indicatorTaskKeySchema,
  indicatorTaskStatusSchema,
);

/** Something a reviewer wrote in a review response, with their display name. */
export const reviewerCommentSchema = z.object({
  notes: z.string(),
  reviewerName: z.string(),
});

/** One task a review response flagged, with the reviewer's notes, and whether it is saved since. */
export const indicatorTaskFlagSchema = reviewerCommentSchema.extend({
  task: flaggableTaskKeySchema,
  cleared: z.boolean(),
});

/** What the round of review that sent the draft back asked for, and the publisher's reply. */
export const indicatorTaskListReviewSchema = z.object({
  kind: revisionKindSchema,
  clarificationRequest: reviewerCommentSchema.nullable(),
  flags: z.array(indicatorTaskFlagSchema),
  revisionResponse: z.string().nullable(),
});

/**
 * Everything the task list page shows about a draft in one answer: what the indicator is
 * called and its statuses, as the detail response gives them, whether this edit changes a
 * published indicator, and where each task stands.
 */
export const indicatorTaskListSchema = z.object({
  indicator: indicatorAdminDetailSchema.pick({
    id: true,
    shortId: true,
    name: true,
    indicatorStatus: true,
    // Nullable as picked, but never null here: the endpoint answers 404 when there is no draft.
    draftStatus: true,
    draftSubmissionStatus: true,
    draftResponseKind: true,
    draftUpdateDecision: true,
  }),
  /** True when the indicator is live, so this edit revises what the public has. */
  isUpdate: z.boolean(),
  /**
   * True once the step on offer would pass: every task complete, and for a draft sent back, no
   * flagged task left unsaved and the reply written.
   */
  canSubmit: z.boolean(),
  tasks: indicatorTaskStatusesSchema,
  /**
   * On an update, the tasks whose answers differ from the published version's. The publishing
   * date and the update summary are never listed, because every update answers them afresh.
   * Empty for a new indicator.
   */
  changedTasks: z.array(indicatorTaskKeySchema),
  /** The round of review that sent the draft back; null unless its latest submission was. */
  review: indicatorTaskListReviewSchema.nullable(),
  /** The draft's last edit, which a submission sends back to confirm the draft it was shown. */
  draftUpdatedAt: z.iso.datetime(),
  /** False while the draft is locked for review, so none of its tasks may be edited. */
  editable: z.boolean(),
  actions: indicatorActionsSchema,
});

/** `no_draft` is the PATCH route's word for an indicator with nothing to edit. */
export const indicatorTaskListErrorSchema = z.object({
  error: z.enum(['invalid_id', 'not_found', 'no_draft']),
});

/**
 * The 409 answers to opening a draft of a live indicator to update it. `draft_exists` means one
 * is open already, perhaps from a repeat of the same request. `not_published` means there is no
 * published version to open it from. A missing indicator is a 404, which the client throws.
 */
export const indicatorStartUpdateErrorSchema = z.object({
  error: z.enum(['invalid_id', 'draft_exists', 'not_published']),
});

/**
 * The Entra object ids of everyone in the groups that review indicators. The API can't ask Entra
 * itself, so it takes the list from a client with the `Directory.Report` scope, on each request.
 */
const reviewerOidsSchema = z.array(z.uuid());

/**
 * A submission confirms the draft as the task list showed it, by its last edit. A resubmission
 * keeps those of its reviewers who are in `reviewerOids`, so without the list it keeps none.
 */
export const indicatorSubmitSchema = z.object({
  draftUpdatedAt: z.iso.datetime(),
  reviewerOids: reviewerOidsSchema.optional(),
});

/** A discard confirms the draft as its page showed it, by its last edit. */
export const indicatorDiscardSchema = z.object({ draftUpdatedAt: z.iso.datetime() });

/**
 * The 400 and 409 answers. `upload_running` means a data table is being uploaded to the draft.
 * `already_discarded` means there is no draft: a live indicator has none left, or a new indicator
 * was deleted by another discard this one waited for. A missing indicator is a 404, which the
 * client throws, and is what a new indicator's discarded draft answers from then on.
 */
export const indicatorDiscardErrorSchema = z.object({
  error: z.enum([
    'invalid_id',
    'invalid_draft_updated_at',
    'not_allowed',
    'changed',
    'upload_running',
    'already_discarded',
  ]),
});

/** The 400 and 409 answers. A missing indicator or draft is a 404, which the client throws. */
export const indicatorSubmitErrorSchema = z.object({
  error: z.enum([
    'invalid_id',
    'invalid_draft_updated_at',
    'invalid_request',
    'not_allowed',
    'changed',
    'incomplete',
    'flagged',
    'no_response',
  ]),
});

/** A withdrawal names the submission the publisher was shown, so it never ends a newer one. */
export const indicatorWithdrawSchema = z.object({
  submissionNumber: z.number().int().positive(),
});

/** The 400 and 409 answers, as the submission's. */
export const indicatorWithdrawErrorSchema = z.object({
  error: z.enum(['invalid_id', 'invalid_submission_number', 'not_allowed', 'changed']),
});

/**
 * An assignment names the submission and the reviewers the manager was shown, so it never
 * overwrites a change they have not seen. It replaces the reviewers with `reviewerIds`, FPHD's
 * user ids, each of whom must be one of `reviewerOids`.
 */
export const indicatorAssignReviewersSchema = z.object({
  submissionNumber: z.number().int().positive(),
  previousReviewerIds: z.array(z.uuid()),
  reviewerIds: z.array(z.uuid()),
  reviewerOids: reviewerOidsSchema,
});

/** The 400 and 409 answers. A missing indicator or draft is a 404, which the client throws. */
export const indicatorAssignReviewersErrorSchema = z.object({
  error: z.enum([
    'invalid_id',
    'invalid_request',
    'no_reviewers',
    'duplicate_reviewers',
    'not_allowed',
    'changed',
    'not_a_reviewer',
  ]),
});

export type IndicatorAssignReviewersError = z.infer<typeof indicatorAssignReviewersErrorSchema>;

/** A reviewer the IMRG manager may assign, with how many indicators they are reviewing now. */
export const reviewerOptionSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  assignedIndicatorCount: z.number().int().min(0),
});

/** Asks which of the people in the reviewer groups may review an indicator. */
export const reviewerOptionsRequestSchema = z.object({ reviewerOids: reviewerOidsSchema });

/** The 400 answers. A missing indicator is a 404. */
export const reviewerOptionsErrorSchema = z.object({
  error: z.enum(['invalid_id', 'invalid_request']),
});

/** The reviewers who may review an indicator: neither its creator nor its submitter. */
export const reviewerOptionsSchema = z.object({ reviewers: z.array(reviewerOptionSchema) });

export type ReviewerOption = z.infer<typeof reviewerOptionSchema>;
export type ReviewerOptionsError = z.infer<typeof reviewerOptionsErrorSchema>;
export type ReviewerOptions = z.infer<typeof reviewerOptionsSchema>;

export type IndicatorTaskStatus = z.infer<typeof indicatorTaskStatusSchema>;
export type IndicatorTaskKey = z.infer<typeof indicatorTaskKeySchema>;
export type IndicatorTaskStatuses = z.infer<typeof indicatorTaskStatusesSchema>;
export type IndicatorTaskList = z.infer<typeof indicatorTaskListSchema>;
export type IndicatorTaskListReview = z.infer<typeof indicatorTaskListReviewSchema>;
export type ReviewerComment = z.infer<typeof reviewerCommentSchema>;
export type IndicatorStartUpdateError = z.infer<typeof indicatorStartUpdateErrorSchema>;
export type IndicatorSubmitError = z.infer<typeof indicatorSubmitErrorSchema>;
export type IndicatorDiscardError = z.infer<typeof indicatorDiscardErrorSchema>;
export type IndicatorWithdrawError = z.infer<typeof indicatorWithdrawErrorSchema>;
