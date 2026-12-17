import type { IndicatorAccess } from '@fphd/auth/permissions';
import { z } from '@fphd/config/zod';
import { INDICATOR_STATUSES, type IndicatorStatus } from '@fphd/utils/indicator-status';
import { INDICATOR_STEPS, type IndicatorStep } from '@fphd/utils/indicator-step';
import { INDICATOR_SUBMISSION_STATUSES } from '@fphd/utils/indicator-submission-status';
import { INDICATOR_TASK_KEYS } from '@fphd/utils/indicator-task-key';
import { type SlugProblem, slugProblem } from '@fphd/utils/slug';
import { UPDATE_DECISIONS } from '@fphd/utils/update-decision';

import { editVersionSchema } from './edit-version-contract.ts';
import { flaggableTaskKeySchema, reviewResponseKindSchema } from './review-response-contract.ts';
import { revisionKindSchema } from './revision-response-contract.ts';
import { shortText } from './text-contract.ts';
import { topicContentItemSchema } from './topic-content-contract.ts';

/**
 * The wire contract for the internal API, shared by its routers and the internal web app's
 * loaders. Like the public contract it imports only zod and the slug rule, on its own subpath,
 * so the web app takes no Express or database dependency. Ids appear here and nowhere in the
 * public contract: a write needs a stable address, and the slug changes with the name.
 */
/**
 * Where the internal API mounts the public API again for the preview of indicator `:id`. A public
 * API path appended to it asks the same of the indicator's draft or scheduled version.
 */
export const PREVIEW_API_PATH = '/api/internal/indicators/:id/preview';

/** Why the slug rule refuses a name, in the words the publisher reads. */
const SLUG_PROBLEM_MESSAGES: Record<SlugProblem, string> = {
  digits: 'Enter a name that is not only numbers',
  empty: 'Enter a name that includes letters or numbers',
  reserved: 'Enter a different name, this one is reserved for the service',
};

export const topicIdSchema = z.uuid();

/** A draft until it is published, then live until it is retired. Only live topics are public. */
export const topicStatusSchema = z.enum(['draft', 'live', 'retired']);

export const topicAdminSummarySchema = z.object({
  id: topicIdSchema,
  slug: z.string().min(1),
  title: z.string().min(1),
  status: topicStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** The display name of whoever last changed the topic. */
  lastEditedBy: z.string(),
});

export const topicAdminSummaryListSchema = z.array(topicAdminSummarySchema);

export const topicAdminDetailSchema = topicAdminSummarySchema.extend({
  /** A hash of the editable fields. A save sends it back to show it saw the latest values. */
  version: editVersionSchema,
});

export const subtopicIdSchema = z.uuid();

/** A sub-topic as the topic's overview lists it, with the version its rename form sends back. */
export const subtopicAdminSchema = z.object({
  id: subtopicIdSchema,
  slug: z.string().min(1),
  title: z.string().min(1),
  version: editVersionSchema,
});

/**
 * The topic's overview: the topic, its sub-topics by name, and each field of its page content in
 * the order the Page content tab lists them.
 */
export const topicOverviewSchema = topicAdminDetailSchema.extend({
  subtopics: z.array(subtopicAdminSchema),
  pageContent: z.array(topicContentItemSchema),
});

/**
 * A name the slug is made from: trimmed before it is measured, and held to the slug rule. Whether
 * another row has used the slug is left to the database, which reports it on the name.
 */
function sluggedName(emptyMessage: string) {
  return z
    .string()
    .trim()
    .min(1, emptyMessage)
    .superRefine((title, ctx) => {
      const problem = slugProblem(title);

      if (problem !== undefined) {
        ctx.addIssue({ code: 'custom', message: SLUG_PROBLEM_MESSAGES[problem] });
      }
    });
}

/** What the add and rename topic forms ask for, with the messages they show. */
export const topicUpdateSchema = z.object({
  title: sluggedName('Enter the name of the topic'),
});

/** What the add and rename sub-topic forms ask for, with the messages they show. */
export const subtopicUpdateSchema = z.object({
  title: sluggedName('Enter the name of the sub-topic'),
});

/** The message for a name another sub-topic of the same topic has. */
export const SUBTOPIC_NAME_TAKEN = 'Enter a different name, this topic has a sub-topic called that';

export const subtopicCreateResponseSchema = z.object({ subtopic: subtopicAdminSchema });

export const subtopicUpdateResponseSchema = z.object({
  /** False when the submission matched the stored sub-topic, so nothing was written. */
  changed: z.boolean(),
  subtopic: subtopicAdminSchema,
});

/** The message for a name whose slug another topic carries, or carried before a rename. */
export const TOPIC_NAME_TAKEN = 'Enter a different name, another topic has used this one';

export const topicFieldSchema = z.enum(['title']);

export const topicFieldErrorsSchema = z.partialRecord(topicFieldSchema, z.string());

/** A topic as a create or rename returns it. Whoever made the write is its last editor. */
export const topicWrittenSchema = topicAdminDetailSchema.omit({ lastEditedBy: true });

export const topicCreateResponseSchema = z.object({
  topic: topicWrittenSchema,
});

/** A rename's answer, and a status change's, whose topic carries its new status. */
export const topicUpdateResponseSchema = z.object({
  /** False when the submission matched the stored topic, so nothing was written. */
  changed: z.boolean(),
  topic: topicWrittenSchema,
});

/**
 * The 400 and 409 errors. `validation_failed` and `slug_taken` name the fields at fault.
 * `changed` means someone edited the topic after the form was shown, and includes the topic's
 * current version.
 */
export const topicUpdateErrorSchema = z.discriminatedUnion('error', [
  z.object({ error: z.literal('invalid_id') }),
  z.object({ error: z.literal('invalid_version') }),
  z.object({ error: z.literal('changed'), version: editVersionSchema }),
  z.object({
    error: z.enum(['validation_failed', 'slug_taken']),
    fieldErrors: topicFieldErrorsSchema,
  }),
]);

/** Removing a sub-topic answers 204, or 404 when it has gone. It is never refused. */
export const subtopicDeleteErrorSchema = z.never();

/**
 * The move the admin asked for: publish a draft, retire a live topic or unretire a retired one.
 * Naming the move, not the status it ends in, means a page shown before someone else changed the
 * topic cannot make a move its admin never saw, such as a stale Publish unretiring a topic.
 */
export const topicStatusChangeSchema = z.enum(['publish', 'retire', 'unretire']);

export const topicStatusUpdateSchema = z.object({ change: topicStatusChangeSchema });

/** `not_allowed` is a move the topic's status does not allow, such as retiring a draft. */
export const topicStatusErrorSchema = z.object({
  error: z.enum(['invalid_id', 'validation_failed', 'not_allowed']),
});

/** An indicator tagged to a topic, or one that could be, named by its published version. */
export const topicIndicatorSchema = z.object({ id: z.uuid(), name: z.string() });

/** The tag page's choices, ordered by name. */
export const topicIndicatorListSchema = z.object({ indicators: z.array(topicIndicatorSchema) });

/** An indicator on the topic's Indicators tab, and whether the topic highlights it. */
export const topicTaggedIndicatorSchema = topicIndicatorSchema.extend({ highlighted: z.boolean() });

/** The topic's Indicators tab: highlighted indicators first, then by name. */
export const topicTaggedIndicatorListSchema = z.object({
  indicators: z.array(topicTaggedIndicatorSchema),
});

/** Whether the topic is to highlight the indicator on its page. */
export const topicIndicatorHighlightSchema = z.object({ highlighted: z.boolean() });

/** Whether the highlight changed: false when it already stood as asked. */
export const topicIndicatorHighlightedSchema = z.object({ changed: z.boolean() });

/**
 * Only an indicator the topic has can be highlighted. Unhighlighting one the topic doesn't have is
 * not refused: it removes any highlight left from before an update dropped the topic, or changes
 * nothing.
 */
export const topicIndicatorHighlightErrorSchema = z.object({
  error: z.enum(['invalid_id', 'validation_failed', 'not_tagged']),
});

/** One indicator to tag to the topic, and the topic's sub-topic to place it under, if any. */
export const topicIndicatorTagSchema = z.object({
  indicatorId: z.uuid(),
  subtopicId: subtopicIdSchema.nullable(),
});

/** The tag page's list, each indicator once. */
export const topicIndicatorTagsSchema = z.object({
  tags: z
    .array(topicIndicatorTagSchema)
    .min(1)
    .refine((tags) => new Set(tags.map(({ indicatorId }) => indicatorId)).size === tags.length, {
      message: 'Each indicator is tagged once',
    }),
});

/** How many of the indicators gained a link, which is fewer when some already had it. */
export const topicIndicatorsTaggedSchema = z.object({ tagged: z.number().int().nonnegative() });

/**
 * `unknown_subtopic` is a sub-topic the topic no longer has, and `not_published` an indicator that
 * has never been published. Either refuses the whole list, as a page shown before another admin's
 * change would send.
 */
export const topicIndicatorTagErrorSchema = z.discriminatedUnion('error', [
  z.object({ error: z.enum(['invalid_id', 'validation_failed', 'unknown_subtopic']) }),
  z.object({ error: z.literal('not_published'), indicatorIds: z.array(z.uuid()) }),
]);

/**
 * Untagging is refused when the topic does not have the indicator, so nothing would change, and
 * when the topic is the indicator's only one, in its published version or its open update.
 */
export const topicIndicatorUntagErrorSchema = z.object({
  error: z.enum(['not_tagged', 'last_topic']),
});

export type TopicIndicatorUntagError = z.infer<typeof topicIndicatorUntagErrorSchema>;

export type TopicAdminSummary = z.infer<typeof topicAdminSummarySchema>;
export type TopicAdminDetail = z.infer<typeof topicAdminDetailSchema>;
export type TopicWritten = z.infer<typeof topicWrittenSchema>;
export type TopicStatus = z.infer<typeof topicStatusSchema>;
export type TopicStatusChange = z.infer<typeof topicStatusChangeSchema>;
export type TopicStatusUpdate = z.infer<typeof topicStatusUpdateSchema>;
export type TopicStatusError = z.infer<typeof topicStatusErrorSchema>;
export type TopicField = z.infer<typeof topicFieldSchema>;
export type TopicFieldErrors = z.infer<typeof topicFieldErrorsSchema>;
export type TopicUpdate = z.infer<typeof topicUpdateSchema>;
export type TopicCreateResponse = z.infer<typeof topicCreateResponseSchema>;
export type TopicUpdateResponse = z.infer<typeof topicUpdateResponseSchema>;
export type TopicUpdateError = z.infer<typeof topicUpdateErrorSchema>;
export type TopicOverview = z.infer<typeof topicOverviewSchema>;
export type SubtopicAdmin = z.infer<typeof subtopicAdminSchema>;
export type SubtopicUpdate = z.infer<typeof subtopicUpdateSchema>;
export type SubtopicCreateResponse = z.infer<typeof subtopicCreateResponseSchema>;
export type SubtopicUpdateResponse = z.infer<typeof subtopicUpdateResponseSchema>;
export type TopicIndicator = z.infer<typeof topicIndicatorSchema>;
export type TopicTaggedIndicator = z.infer<typeof topicTaggedIndicatorSchema>;
export type TopicIndicatorHighlightError = z.infer<typeof topicIndicatorHighlightErrorSchema>;
export type TopicIndicatorTag = z.infer<typeof topicIndicatorTagSchema>;
export type TopicIndicatorTagError = z.infer<typeof topicIndicatorTagErrorSchema>;

export { INDICATOR_STEPS, type IndicatorStatus, type IndicatorStep };

export const indicatorStatusSchema = z.enum(INDICATOR_STATUSES);

/**
 * The unpublished version's status: a draft, or scheduled once an admin confirms its publication
 * date. Both are the indicator's working version.
 */
export const draftStatusSchema = z.enum(['draft', 'scheduled']);

/** Where the draft's latest submission for review stands. */
export const draftSubmissionStatusSchema = z.enum(INDICATOR_SUBMISSION_STATUSES);

/** What the core team decides should happen to a submitted update. */
export const updateDecisionSchema = z.enum(UPDATE_DECISIONS);

export const indicatorStepSchema = z.enum(INDICATOR_STEPS);

/** The steps a reviewer's response takes, one for each kind of response. */
export const REVIEW_RESPONSE_STEPS: readonly IndicatorStep[] = [
  'give_feedback',
  'request_changes',
  'approve',
];

/** A reviewer assigned to the draft's latest submission. */
export const draftReviewerSchema = z.object({ id: z.uuid(), name: z.string().min(1) });

/**
 * Both statuses are derived from the versions, never stored, and sent as values rather than
 * labels: what each is called is the web UI's decision.
 */
export const indicatorAdminSummarySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  /** The team whose publishers own it. */
  teamId: z.uuid(),
  updatedAt: z.iso.datetime(),
  indicatorStatus: indicatorStatusSchema,
  /** Null while the indicator has no draft, which for a live one means it is published as is. */
  draftStatus: draftStatusSchema.nullable(),
  /** True while the draft is under review, so no publisher may edit it; false with no draft. */
  draftLocked: z.boolean(),
  /** Null until the draft is first submitted, and while there is no draft. */
  draftSubmissionStatus: draftSubmissionStatusSchema.nullable(),
  /** What the latest response to the draft's latest submission said; null until there is one. */
  draftResponseKind: reviewResponseKindSchema.nullable(),
  /**
   * The core team's decision on the draft's latest submission when it is an update. Null while a
   * submitted update waits for the decision, and always null for a new indicator.
   */
  draftUpdateDecision: updateDecisionSchema.nullable(),
  /** The reviewers of the draft's latest submission, by name; empty until they are assigned. */
  draftReviewers: z.array(draftReviewerSchema),
});

/** What the permission checks need to know about an indicator, from its row or its detail. */
export function indicatorAccess({
  teamId,
  draftReviewers,
}: Pick<IndicatorAdminSummary, 'teamId' | 'draftReviewers'>): IndicatorAccess {
  return { teamId, reviewerIds: draftReviewers.map(({ id }) => id) };
}

/** Parsed from a query string, so the page arrives as text; absent means the first page. */
export const indicatorPageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
});

/** The longest search the dashboard accepts, which its search box also enforces. */
export const INDICATOR_SEARCH_MAX_LENGTH = 200;

/**
 * The dashboard's search, which every list on it takes. An absent, empty or blank search means
 * no search, so the lists are unfiltered.
 */
export const indicatorSearchQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(INDICATOR_SEARCH_MAX_LENGTH)
    .optional()
    .transform((search) => (search === '' ? undefined : search)),
});

/**
 * The API list's filter: `teams=own` keeps to the teams the user publishes for, and `teams=other`
 * to every indicator they may see outside them.
 */
export const indicatorListTeamsQuerySchema = z.object({
  teams: z.enum(['own', 'other']).optional(),
});

/** A dashboard row, which names the team and the people for the publisher to read. */
export const indicatorAdminListItemSchema = indicatorAdminSummarySchema.extend({
  teamName: z.string(),
  /** The display name of whoever wrote the indicator's first version. */
  createdBy: z.string().nullable(),
  /** The display name of whoever made the edit `updatedAt` dates. */
  lastEditedBy: z.string().nullable(),
  /** When the draft asks to be published; null with no draft, or before a date is entered. */
  draftScheduledPublishAt: z.iso.datetime().nullable(),
  /** Whether the draft asks to be published inside the notice period; false with no draft. */
  draftFastTracked: z.boolean(),
  /** When the version now live was published; null while the indicator is new. */
  publishedAt: z.iso.datetime().nullable(),
});

export const indicatorAdminPageSchema = z.object({
  indicators: z.array(indicatorAdminListItemSchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
});

/** The submissions an IMRG manager works through, oldest submission first. */
export const indicatorsUnderReviewSchema = z.object({
  /** Waiting for reviewers: the latest submission is `submitted`. */
  unassigned: z.array(indicatorAdminListItemSchema),
  /** Reviewers assigned: the latest submission is in review, sent back for changes or approved. */
  assigned: z.array(indicatorAdminListItemSchema),
});

/**
 * The submissions assigned to a reviewer that are in review or sent back for changes, oldest
 * submission first.
 */
export const indicatorsToReviewSchema = z.object({
  indicators: z.array(indicatorAdminListItemSchema),
});

/**
 * The approved indicators waiting to be published, whether their date is confirmed or not,
 * soonest publication date first.
 */
export const indicatorsScheduledSchema = z.object({
  indicators: z.array(indicatorAdminListItemSchema),
});

/** The submitted updates waiting for the core team's decision, oldest submission first. */
export const updatesAwaitingDecisionSchema = z.object({
  indicators: z.array(indicatorAdminListItemSchema),
});

export const indicatorIdSchema = z.uuid();

/** The workflow steps the user may take on the indicator now, so the web offers only those. */
export const indicatorActionsSchema = z.array(indicatorStepSchema);

export const indicatorAdminDetailSchema = indicatorAdminSummarySchema.extend({
  /** The public indicator number, which is what a publisher knows an indicator by. */
  shortId: z.number().int(),
  /** The published version's slug: the indicator's public address, absent until it has one. */
  publishedSlug: z.string().min(1).nullable(),
  /** The draft's latest submission, which a withdrawal names; null until the first. */
  draftSubmissionNumber: z.number().int().positive().nullable(),
  /** When the draft asks to be published; null with no draft or no answer yet. */
  draftScheduledPublishAt: z.iso.datetime().nullable(),
  /** Why the publisher asks for the draft to be fast-tracked; null when it is not. */
  draftFastTrackReason: z.string().nullable(),
  /** When the draft was first submitted, which no IMRG review date may precede; null until then. */
  draftFirstSubmittedAt: z.iso.datetime().nullable(),
  /** The latest response to the draft's latest submission, null until a reviewer responds. */
  draftResponse: z
    .object({
      kind: reviewResponseKindSchema,
      /** How many tasks it flagged; none means it asked only for clarification. */
      flaggedTaskCount: z.number().int().min(0),
    })
    .nullable(),
  /** A hash of the name. A rename sends it back to show it saw the latest name. */
  nameVersion: editVersionSchema,
  /** When the draft was last edited, which a discard names; null with no draft. */
  draftUpdatedAt: z.iso.datetime().nullable(),
  /** Whether the user may discard the draft now. */
  canDiscardDraft: z.boolean(),
  actions: indicatorActionsSchema,
});

/**
 * The one answer the name page asks for, whether it starts an indicator or renames a draft.
 * The name carries the indicator's public address, so it is held to the slug rule here
 * rather than at the write, where a name that yields no slug is a bug.
 */
export const indicatorNameSchema = z.object({
  name: shortText('Indicator name')
    .min(1, 'Enter the name of the indicator')
    .superRefine((name, ctx) => {
      const problem = slugProblem(name);

      if (problem !== undefined) {
        ctx.addIssue({ code: 'custom', message: SLUG_PROBLEM_MESSAGES[problem] });
      }
    }),
});

/** The team a new indicator joins, which its creator chooses from their own before naming it. */
export const indicatorTeamSchema = z.object({ teamId: z.uuid() });

/**
 * The id a new indicator takes, which the name page mints when it is shown. A double click or a
 * retry sends the same id again, so the API can tell it from a second indicator of the same name.
 */
export const indicatorCreateIdSchema = z.object({ id: z.uuidv7() });

export const indicatorFieldSchema = z.enum(['name']);

export const indicatorFieldErrorsSchema = z.partialRecord(indicatorFieldSchema, z.string());

/**
 * The 400 and 409 answers. A missing or malformed team or id names no field: the name page never
 * asks for one. `id_taken` means another indicator has the id, and the request is not a repeat of
 * the one that created it.
 */
export const indicatorCreateErrorSchema = z.discriminatedUnion('error', [
  z.object({ error: z.enum(['invalid_team', 'invalid_id', 'id_taken']) }),
  z.object({
    error: z.enum(['validation_failed', 'slug_taken']),
    fieldErrors: indicatorFieldErrorsSchema,
  }),
]);

/**
 * The 400 and 409 errors. `validation_failed` and `slug_taken` name the fields at fault.
 * `locked` means the draft is locked for review. `changed` means someone renamed the draft
 * after the page was shown, and includes the name's current version. A missing indicator or
 * draft is a 404, which the client throws.
 */
export const indicatorUpdateErrorSchema = z.discriminatedUnion('error', [
  z.object({ error: z.literal('invalid_id') }),
  z.object({ error: z.literal('invalid_version') }),
  z.object({ error: z.literal('locked') }),
  z.object({ error: z.literal('changed'), version: editVersionSchema }),
  z.object({
    error: z.enum(['validation_failed', 'slug_taken']),
    fieldErrors: indicatorFieldErrorsSchema,
  }),
]);

export type IndicatorAdminSummary = z.infer<typeof indicatorAdminSummarySchema>;
export type IndicatorAdminListItem = z.infer<typeof indicatorAdminListItemSchema>;
export type IndicatorAdminPage = z.infer<typeof indicatorAdminPageSchema>;
export type IndicatorsUnderReview = z.infer<typeof indicatorsUnderReviewSchema>;
export type IndicatorsToReview = z.infer<typeof indicatorsToReviewSchema>;
export type IndicatorsScheduled = z.infer<typeof indicatorsScheduledSchema>;
export type UpdatesAwaitingDecision = z.infer<typeof updatesAwaitingDecisionSchema>;
export type DraftStatus = z.infer<typeof draftStatusSchema>;
export type DraftSubmissionStatus = z.infer<typeof draftSubmissionStatusSchema>;
export type UpdateDecision = z.infer<typeof updateDecisionSchema>;
export type DraftReviewer = z.infer<typeof draftReviewerSchema>;
export type IndicatorAdminDetail = z.infer<typeof indicatorAdminDetailSchema>;
export type DraftResponse = NonNullable<IndicatorAdminDetail['draftResponse']>;
export type IndicatorName = z.infer<typeof indicatorNameSchema>;
export type IndicatorTeam = z.infer<typeof indicatorTeamSchema>;
export type IndicatorField = z.infer<typeof indicatorFieldSchema>;
export type IndicatorFieldErrors = z.infer<typeof indicatorFieldErrorsSchema>;
export type IndicatorCreateError = z.infer<typeof indicatorCreateErrorSchema>;
export type IndicatorUpdateError = z.infer<typeof indicatorUpdateErrorSchema>;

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

/** A submission confirms the draft as the task list showed it, by its last edit. */
export const indicatorSubmitSchema = z.object({ draftUpdatedAt: z.iso.datetime() });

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
 * overwrites a change they have not seen. It replaces the reviewers with `reviewerIds`.
 */
export const indicatorAssignReviewersSchema = z.object({
  submissionNumber: z.number().int().positive(),
  previousReviewerIds: z.array(z.uuid()),
  reviewerIds: z.array(z.uuid()),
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

export type IndicatorAssignReviewers = z.infer<typeof indicatorAssignReviewersSchema>;
export type IndicatorAssignReviewersError = z.infer<typeof indicatorAssignReviewersErrorSchema>;

/** A reviewer the IMRG manager may assign, with how many indicators they are reviewing now. */
export const reviewerOptionSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  assignedIndicatorCount: z.number().int().min(0),
});

/** The reviewers who may review an indicator: neither its creator nor its submitter. */
export const reviewerOptionsSchema = z.object({ reviewers: z.array(reviewerOptionSchema) });

export type ReviewerOption = z.infer<typeof reviewerOptionSchema>;
export type ReviewerOptions = z.infer<typeof reviewerOptionsSchema>;

export type IndicatorTaskStatus = z.infer<typeof indicatorTaskStatusSchema>;
export type IndicatorTaskKey = z.infer<typeof indicatorTaskKeySchema>;
export type IndicatorTaskStatuses = z.infer<typeof indicatorTaskStatusesSchema>;
export type IndicatorTaskList = z.infer<typeof indicatorTaskListSchema>;
export type IndicatorTaskListReview = z.infer<typeof indicatorTaskListReviewSchema>;
export type IndicatorTaskFlag = z.infer<typeof indicatorTaskFlagSchema>;
export type ReviewerComment = z.infer<typeof reviewerCommentSchema>;
export type IndicatorTaskListError = z.infer<typeof indicatorTaskListErrorSchema>;
export type IndicatorStartUpdateError = z.infer<typeof indicatorStartUpdateErrorSchema>;
export type IndicatorSubmit = z.infer<typeof indicatorSubmitSchema>;
export type IndicatorSubmitError = z.infer<typeof indicatorSubmitErrorSchema>;
export type IndicatorDiscard = z.infer<typeof indicatorDiscardSchema>;
export type IndicatorDiscardError = z.infer<typeof indicatorDiscardErrorSchema>;
export type IndicatorWithdraw = z.infer<typeof indicatorWithdrawSchema>;
export type IndicatorWithdrawError = z.infer<typeof indicatorWithdrawErrorSchema>;

export * from './data-table-check-contract.ts';
export {
  DATA_TABLE_COLUMNS,
  type DataTableColumn,
  REQUIRED_COLUMNS,
} from './data-table-columns.ts';
export * from './data-table-filter-contract.ts';
export { nameKey } from './data-table-names.ts';
export * from './data-table-reference-contract.ts';
export { ALL_AGES_NAME, ALL_SEXES_NAME } from './data-table-rows.ts';
export * from './data-upload-contract.ts';
export * from './edit-version-contract.ts';
export * from './indicator-ages-contract.ts';
export * from './indicator-benchmarking-contract.ts';
export * from './indicator-calculation-contract.ts';
export * from './indicator-confidence-intervals-contract.ts';
export * from './indicator-definition-and-rationale-contract.ts';
export * from './indicator-format-and-sources-contract.ts';
export * from './indicator-history-contract.ts';
export * from './indicator-justifications-contract.ts';
export * from './indicator-other-comments-contract.ts';
export * from './indicator-other-notes-and-caveats-contract.ts';
export * from './indicator-period-type-contract.ts';
export * from './indicator-polarity-contract.ts';
export * from './indicator-publishing-date-contract.ts';
export * from './indicator-qa-confirmation-contract.ts';
export * from './indicator-research-links-contract.ts';
export * from './indicator-schedule-contract.ts';
export * from './indicator-section-contract.ts';
export * from './indicator-sex-gender-and-ethnicity-contract.ts';
export * from './indicator-sort-contract.ts';
export * from './indicator-tagging-contract.ts';
export * from './indicator-update-frequency-contract.ts';
export * from './indicator-update-summary-contract.ts';
export * from './indicator-value-type-and-units-contract.ts';
export * from './indicator-variance-and-quality-contract.ts';
export * from './notes-for-reviewers-contract.ts';
export * from './publishing-status-contract.ts';
export * from './review-response-contract.ts';
export * from './reviewer-notes-contract.ts';
export * from './revision-response-contract.ts';
export * from './sign-ins-contract.ts';
export * from './topic-content-contract.ts';
export * from './update-decision-contract.ts';
