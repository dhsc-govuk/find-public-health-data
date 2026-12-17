import type { IndicatorAccess } from '@fphd/auth/permissions';
import { z } from '@fphd/config/zod';
import { INDICATOR_STATUSES, type IndicatorStatus } from '@fphd/utils/indicator-status';
import { INDICATOR_STEPS, type IndicatorStep } from '@fphd/utils/indicator-step';
import { INDICATOR_SUBMISSION_STATUSES } from '@fphd/utils/indicator-submission-status';
import { slugProblem } from '@fphd/utils/slug';
import { UPDATE_DECISIONS } from '@fphd/utils/update-decision';

import { editVersionSchema } from './edit-version-contract.ts';
import { reviewResponseKindSchema } from './review-response-contract.ts';
import { SLUG_PROBLEM_MESSAGES, shortText } from './text-contract.ts';

/**
 * Where the internal API mounts the public API again for the preview of indicator `:id`. A public
 * API path appended to it asks the same of the indicator's draft or scheduled version.
 */
export const PREVIEW_API_PATH = '/api/internal/indicators/:id/preview';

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
export type IndicatorField = z.infer<typeof indicatorFieldSchema>;
