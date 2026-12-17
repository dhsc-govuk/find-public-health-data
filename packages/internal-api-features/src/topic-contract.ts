import { z } from '@fphd/config/zod';
import { slugProblem } from '@fphd/utils/slug';

import { editVersionSchema } from './edit-version-contract.ts';
import { SLUG_PROBLEM_MESSAGES } from './text-contract.ts';
import { topicContentItemSchema } from './topic-content-contract.ts';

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
export type TopicStatusError = z.infer<typeof topicStatusErrorSchema>;
export type TopicField = z.infer<typeof topicFieldSchema>;
export type TopicFieldErrors = z.infer<typeof topicFieldErrorsSchema>;
export type TopicUpdate = z.infer<typeof topicUpdateSchema>;
export type TopicOverview = z.infer<typeof topicOverviewSchema>;
export type SubtopicAdmin = z.infer<typeof subtopicAdminSchema>;
export type SubtopicUpdate = z.infer<typeof subtopicUpdateSchema>;
export type TopicIndicator = z.infer<typeof topicIndicatorSchema>;
export type TopicTaggedIndicator = z.infer<typeof topicTaggedIndicatorSchema>;
export type TopicIndicatorHighlightError = z.infer<typeof topicIndicatorHighlightErrorSchema>;
export type TopicIndicatorTag = z.infer<typeof topicIndicatorTagSchema>;
export type TopicIndicatorTagError = z.infer<typeof topicIndicatorTagErrorSchema>;
