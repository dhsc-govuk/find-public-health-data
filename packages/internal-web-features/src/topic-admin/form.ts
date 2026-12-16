import {
  type SubtopicUpdate,
  subtopicUpdateSchema,
  type TopicFieldErrors,
  type TopicUpdate,
  toFieldErrors,
  topicFieldSchema,
  topicUpdateSchema,
} from '@fphd/internal-api-features/contract';

export interface TopicFormValues {
  title: string;
}

type NameFormResult<T> = { ok: true; values: T } | { ok: false; fieldErrors: TopicFieldErrors };

/** The name as typed, untrimmed, so a failed save re-renders the form exactly as submitted. */
export function readTopicForm(formData: FormData): TopicFormValues {
  const title = formData.get('title');
  return { title: typeof title === 'string' ? title : '' };
}

/** The API's schema, applied here first so an invalid submission re-renders with no round trip. */
export function parseTopicForm(formData: FormData): NameFormResult<TopicUpdate> {
  const result = topicUpdateSchema.safeParse(readTopicForm(formData));

  return result.success
    ? { ok: true, values: result.data }
    : { ok: false, fieldErrors: toFieldErrors(result.error, topicFieldSchema) };
}

/** As `parseTopicForm`, for a sub-topic's name, which has its own empty-name message. */
export function parseSubtopicForm(formData: FormData): NameFormResult<SubtopicUpdate> {
  const result = subtopicUpdateSchema.safeParse(readTopicForm(formData));

  return result.success
    ? { ok: true, values: result.data }
    : { ok: false, fieldErrors: toFieldErrors(result.error, topicFieldSchema) };
}

/** The verb a status page asks about, which its question, answers and error all use. */
export type StatusChange = 'retire' | 'unretire';

export const CONFIRM_STATUS_FIELD = 'confirm';

/** Asked when Continue is pressed on a retire or unretire page with neither answer chosen. */
export function statusChangeUnanswered(change: StatusChange): string {
  return `Select whether you want to ${change} this topic`;
}

/** The answer on a retire or unretire page: yes, no, or nothing chosen. */
export function readStatusChangeForm(formData: FormData): 'yes' | 'no' | undefined {
  const answer = formData.get(CONFIRM_STATUS_FIELD);
  return answer === 'yes' || answer === 'no' ? answer : undefined;
}

export const REMOVE_SUBTOPIC_FIELD = 'remove';

/** Asked when Continue is pressed on the remove page with neither answer chosen. */
export const REMOVE_SUBTOPIC_UNANSWERED = 'Select whether you want to remove this sub-topic';

/** The answer on the remove page: yes, no, or nothing chosen. */
export function readRemoveSubtopicForm(formData: FormData): 'yes' | 'no' | undefined {
  const answer = formData.get(REMOVE_SUBTOPIC_FIELD);
  return answer === 'yes' || answer === 'no' ? answer : undefined;
}
