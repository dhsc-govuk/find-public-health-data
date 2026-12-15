import {
  type TopicFieldErrors,
  type TopicUpdate,
  toFieldErrors,
  topicFieldSchema,
  topicUpdateSchema,
} from '@fphd/internal-api-features/contract';

export interface TopicFormValues {
  title: string;
}

type TopicFormResult =
  | { ok: true; values: TopicUpdate }
  | { ok: false; fieldErrors: TopicFieldErrors };

/** The name as typed, untrimmed, so a failed save re-renders the form exactly as submitted. */
export function readTopicForm(formData: FormData): TopicFormValues {
  const title = formData.get('title');
  return { title: typeof title === 'string' ? title : '' };
}

/** The API's schema, applied here first so an invalid submission re-renders with no round trip. */
export function parseTopicForm(formData: FormData): TopicFormResult {
  const result = topicUpdateSchema.safeParse(readTopicForm(formData));

  return result.success
    ? { ok: true, values: result.data }
    : { ok: false, fieldErrors: toFieldErrors(result.error, topicFieldSchema) };
}
