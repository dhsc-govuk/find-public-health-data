import { z } from '@fphd/config/zod';

import { editVersionSchema } from './edit-version-contract.ts';
import { longText } from './text-contract.ts';

/**
 * The fields of a topic's page content, in the order its Page content tab lists them. Each is
 * named as its edit page's address ends. The overview summary is the topic's description, and the
 * others are the sections of the public page's More information tab.
 */
export const TOPIC_CONTENT_FIELDS = [
  'overview-summary',
  'official-statistics',
  'reports',
  'regional-and-local',
  'other-information',
] as const;

export const topicContentFieldSchema = z.enum(TOPIC_CONTENT_FIELDS);

export type TopicContentField = z.infer<typeof topicContentFieldSchema>;

/** Each field's label, which its row on the Page content tab and its edit page's h1 show. */
export const TOPIC_CONTENT_LABELS: Readonly<Record<TopicContentField, string>> = {
  'overview-summary': 'Overview summary',
  'official-statistics': 'Official statistics releases',
  reports: 'Reports',
  'regional-and-local': 'Regional and local information',
  'other-information': 'Other information',
};

/** One field of the topic's page content, as stored, with the version its edit form sends back. */
export const topicContentItemSchema = z.object({
  field: topicContentFieldSchema,
  /** The field's markdown, or an empty string when it has none. */
  text: z.string(),
  version: editVersionSchema,
});

/** What a field's edit form sends. Saving no text clears the field. */
export function topicContentUpdateSchema(field: TopicContentField) {
  return z.object({ content: longText(TOPIC_CONTENT_LABELS[field]) });
}

/** The one input on a page content edit form, which a validation error names. */
export const topicContentFormFieldSchema = z.enum(['content']);

export const topicContentUpdateResponseSchema = z.object({
  /** False when the submission matched the stored field, so nothing was written. */
  changed: z.boolean(),
});

/**
 * The 400 and 409 errors. `changed` means someone edited the field after the form was shown, and
 * includes the field's current version. Edits to the topic's other fields are not changes to it.
 */
export const topicContentUpdateErrorSchema = z.discriminatedUnion('error', [
  z.object({ error: z.literal('invalid_id') }),
  z.object({ error: z.literal('invalid_version') }),
  z.object({ error: z.literal('changed'), version: editVersionSchema }),
  z.object({
    error: z.literal('validation_failed'),
    fieldErrors: z.partialRecord(topicContentFormFieldSchema, z.string()),
  }),
]);

export type TopicContentItem = z.infer<typeof topicContentItemSchema>;
export type TopicContentUpdateError = z.infer<typeof topicContentUpdateErrorSchema>;
