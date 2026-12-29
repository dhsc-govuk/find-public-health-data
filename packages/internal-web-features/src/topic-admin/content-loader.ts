// No @fphd/ui imports here, so the loaders unit-test without the jsdom the components need.
import {
  TOPIC_CONTENT_LABELS,
  type TopicContentField,
  toFieldErrors,
  topicContentFieldSchema,
  topicContentFormFieldSchema,
  topicContentUpdateErrorSchema,
  topicContentUpdateResponseSchema,
  topicContentUpdateSchema,
  topicOverviewSchema,
} from '@fphd/internal-api-features/contract';
import { apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { setFlash } from '@fphd/web-server/flash';
import { notFound } from '@fphd/web-server/not-found';
import { type LoaderFunctionArgs, redirect } from 'react-router';

import { versionedAction } from '../edit-version.ts';
import { type FormRefusal, formRefusal } from '../form/form-refusal.ts';
import { requireTopicId } from './loader.ts';
import { pageContentTabPath } from './paths.ts';

/** The field an edit page is about, from its address. Any other address is not found. */
function requireContentField(params: LoaderFunctionArgs['params']): TopicContentField {
  const field = topicContentFieldSchema.safeParse(params.field);

  if (!field.success) throw notFound();

  return field.data;
}

export interface TopicContentPageData {
  topic: { id: string; title: string };
  field: TopicContentField;
  label: string;
  /** The field's markdown as stored, which the form starts with. */
  text: string;
  /** The version of the field when the page was shown, which the form sends back. */
  version: string;
}

/** The field a page content edit page is about, read from its topic's overview. */
export async function loadTopicContentToEdit({
  context,
  params,
}: LoaderFunctionArgs): Promise<TopicContentPageData> {
  const id = requireTopicId(params);
  const field = requireContentField(params);
  const topic = await context
    .get(apiContext)
    .get(apiPath`/api/internal/topics/${id}`, topicOverviewSchema);
  const item = topic.pageContent.find((candidate) => candidate.field === field);

  // The API lists every field, so a topic without this one answered a different contract.
  if (item === undefined) throw new Error(`The overview of topic ${id} has no ${field}`);

  return {
    topic: { id: topic.id, title: topic.title },
    field,
    label: TOPIC_CONTENT_LABELS[field],
    text: item.text,
    version: item.version,
  };
}

/** Shown when a save is rejected because someone changed the field after the page loaded. */
export const TOPIC_CONTENT_CHANGED =
  'Someone else has changed this content since you opened this page. Your changes have not been saved. Select Save to save them and replace their changes.';

export interface SaveTopicContentFailure extends FormRefusal<'content'> {
  /** What was typed, so the form shows it again in place of the stored text. */
  content: string;
  /** The version the next save sends. See `versionedAction`. */
  version?: string;
}

function readContent(formData: FormData): string {
  const content = formData.get('content');
  return typeof content === 'string' ? content : '';
}

/**
 * Saves the field against the version the page was shown, then returns to the topic's Page
 * content tab with a flash. Empty text clears the field. If the field has changed since, nothing
 * is saved.
 */
export const saveTopicContent = versionedAction(
  async (
    { context, params },
    { formData, version },
  ): Promise<SaveTopicContentFailure | Response> => {
    const id = requireTopicId(params);
    const field = requireContentField(params);
    const content = readContent(formData);
    const submission = topicContentUpdateSchema(field).safeParse({ content });

    if (!submission.success) {
      return {
        content,
        fieldErrors: toFieldErrors(submission.error, topicContentFormFieldSchema),
      };
    }

    const result = await context
      .get(apiContext)
      .put(
        apiPath`/api/internal/topics/${id}/content/${field}`,
        { ...submission.data, version },
        topicContentUpdateResponseSchema,
        topicContentUpdateErrorSchema,
      );

    if (!result.ok) {
      return result.error.error === 'changed'
        ? {
            content,
            fieldErrors: {},
            formError: TOPIC_CONTENT_CHANGED,
            version: result.error.version,
          }
        : { content, ...formRefusal(result.error) };
    }

    setFlash(context, result.data.changed ? 'page-content-updated' : 'topic-unchanged');

    return redirect(pageContentTabPath(id));
  },
);
