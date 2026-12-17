// No @fphd/ui imports here, so the loaders unit-test without the jsdom the components need.
import {
  type SubtopicAdmin,
  subtopicCreateResponseSchema,
  subtopicDeleteErrorSchema,
  subtopicIdSchema,
  subtopicUpdateResponseSchema,
  type TopicAdminDetail,
  type TopicField,
  type TopicOverview,
  type TopicStatus,
  topicAdminDetailSchema,
  topicAdminSummaryListSchema,
  topicCreateResponseSchema,
  topicIdSchema,
  topicOverviewSchema,
  topicStatusErrorSchema,
  topicTaggedIndicatorListSchema,
  topicUpdateErrorSchema,
  topicUpdateResponseSchema,
} from '@fphd/internal-api-features/contract';
import { apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { setFlash, takeFlash } from '@fphd/web-server/flash';
import { type ActionFunctionArgs, type LoaderFunctionArgs, redirect } from 'react-router';

import { versionedAction } from '../edit-version.ts';
import { type FormRefusal, formRefusal } from '../form/form-refusal.ts';
import {
  parseSubtopicForm,
  parseTopicForm,
  REMOVE_SUBTOPIC_UNANSWERED,
  readRemoveSubtopicForm,
  readStatusChangeForm,
  readTopicForm,
  type StatusChange,
  statusChangeUnanswered,
  type TopicFormValues,
} from './form.ts';
import { INDICATOR_SEARCH_PARAM, subtopicsTabPath, topicOverviewPath } from './paths.ts';

export type {
  SubtopicAdmin,
  TopicAdminDetail,
  TopicAdminSummary,
  TopicOverview,
} from '@fphd/internal-api-features/contract';

/** Resolved on the server so a cookie value is only ever a key into copy written here. */
const FLASH_MESSAGES = {
  'topic-created': 'Topic created',
  'topic-renamed': 'Topic renamed',
  'topic-unchanged': 'No changes were made',
  'topic-status-moved': "No changes were made because the topic's status has changed",
  'topic-published': 'Topic published',
  'topic-retired': 'Topic retired',
  'topic-unretired': 'Topic unretired',
  'subtopic-added': 'Sub-topic added',
  'subtopic-renamed': 'Sub-topic renamed',
  'subtopic-removed': 'Sub-topic removed',
  'indicator-tagged': 'Indicator tagged',
  'indicators-tagged': 'Indicators tagged',
  'indicator-untagged': 'Indicator untagged',
  'indicator-highlighted': 'Indicator highlighted',
  'indicator-unhighlighted': 'Indicator unhighlighted',
  'page-content-updated': 'Page content updated',
} as const;

export type FlashKey = keyof typeof FLASH_MESSAGES;

// `in` would also admit inherited keys like 'constructor', turning the lookup into a function.
function isFlashKey(value: string | undefined): value is FlashKey {
  return value !== undefined && Object.hasOwn(FLASH_MESSAGES, value);
}

export function requireTopicId(params: LoaderFunctionArgs['params']): string {
  const id = topicIdSchema.safeParse(params.id);

  if (!id.success) throw new Response('Not Found', { status: 404 });

  return id.data;
}

export async function loadAdminTopics({ context }: LoaderFunctionArgs) {
  const topics = await context
    .get(apiContext)
    .get('/api/internal/topics', topicAdminSummaryListSchema);
  // Taken after the fetch, so a failed page load does not consume the message it would show.
  const flash = takeFlash(context);

  return {
    topics,
    notification: isFlashKey(flash) ? FLASH_MESSAGES[flash] : undefined,
  };
}

function requireSubtopicId(params: LoaderFunctionArgs['params']): string {
  const id = subtopicIdSchema.safeParse(params.subtopicId);

  if (!id.success) throw new Response('Not Found', { status: 404 });

  return id.data;
}

/** The indicators whose name holds every word of the search, ignoring case. */
function indicatorsMatching<Indicator extends { name: string }>(
  indicators: readonly Indicator[],
  search: string,
): Indicator[] {
  const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return indicators.filter(({ name }) => {
    const lowered = name.toLocaleLowerCase();
    return words.every((word) => lowered.includes(word));
  });
}

/**
 * The topic's overview: its status, its last editor, its sub-topics, the indicators tagged to it
 * and its page content. The Indicators tab's search narrows the indicators; `taggedCount` is how
 * many it has in all, so the tab can tell a topic with none from a search that matches none.
 *
 * The page content's renderer is imported only when the loader runs. Other topic pages import
 * values from this module, and a static import would bring the Markdown renderer into the
 * browser's code for every one of them.
 */
export async function loadAdminTopic({ context, params, request }: LoaderFunctionArgs) {
  const id = requireTopicId(params);
  const api = context.get(apiContext);
  const [topic, { indicators }, { pageContentRows }] = await Promise.all([
    api.get(apiPath`/api/internal/topics/${id}`, topicOverviewSchema),
    api.get(apiPath`/api/internal/topics/${id}/indicators`, topicTaggedIndicatorListSchema),
    import('./page-content-rows.ts'),
  ]);
  const search = new URL(request.url).searchParams.get(INDICATOR_SEARCH_PARAM)?.trim() ?? '';
  const flash = takeFlash(context);

  return {
    topic,
    indicators: indicatorsMatching(indicators, search),
    taggedCount: indicators.length,
    search,
    pageContent: pageContentRows(topic.pageContent),
    notification: isFlashKey(flash) ? FLASH_MESSAGES[flash] : undefined,
  };
}

/** The topic for the rename page, with the version its form sends back. */
export async function loadAdminTopicToEdit({ context, params }: LoaderFunctionArgs) {
  const id = requireTopicId(params);

  return {
    topic: await context
      .get(apiContext)
      .get(apiPath`/api/internal/topics/${id}`, topicAdminDetailSchema),
  };
}

/** Shown when a save is rejected because someone changed the topic after the page loaded. */
export const TOPIC_CHANGED =
  'Someone else has changed this topic since you opened this page. Your changes have not been saved. Select Continue to save them and replace their changes.';

export interface SaveTopicFailure extends FormRefusal<TopicField> {
  values: TopicFormValues;
  /** When editing, the version the next save sends. See `versionedAction`. */
  version?: string;
}

/**
 * Redirects to the topic's overview on success, so a refresh does not re-submit, and the outcome
 * arrives there as a flash. The overview is addressed by id, which a rename leaves alone. If the
 * topic has changed since the page was shown, nothing is saved.
 */
export const saveTopic = versionedAction(
  async ({ context, params }, { formData, version }): Promise<SaveTopicFailure | Response> => {
    const id = requireTopicId(params);
    const submission = parseTopicForm(formData);

    if (!submission.ok) {
      return { values: readTopicForm(formData), fieldErrors: submission.fieldErrors };
    }

    const result = await context
      .get(apiContext)
      .put(
        apiPath`/api/internal/topics/${id}`,
        { ...submission.values, version },
        topicUpdateResponseSchema,
        topicUpdateErrorSchema,
      );

    if (!result.ok) {
      const values = readTopicForm(formData);

      return result.error.error === 'changed'
        ? { values, fieldErrors: {}, formError: TOPIC_CHANGED, version: result.error.version }
        : { values, ...formRefusal(result.error) };
    }

    setFlash(context, result.data.changed ? 'topic-renamed' : 'topic-unchanged');

    return redirect(topicOverviewPath(id));
  },
);

/** Redirects to the new topic's overview with a flash, the same shape as a rename. */
export async function createTopic({
  context,
  request,
}: ActionFunctionArgs): Promise<SaveTopicFailure | Response> {
  const formData = await request.formData();
  const submission = parseTopicForm(formData);

  if (!submission.ok) {
    return { values: readTopicForm(formData), fieldErrors: submission.fieldErrors };
  }

  const result = await context
    .get(apiContext)
    .post(
      '/api/internal/topics',
      submission.values,
      topicCreateResponseSchema,
      topicUpdateErrorSchema,
    );

  if (!result.ok) {
    return { values: readTopicForm(formData), ...formRefusal(result.error) };
  }

  setFlash(context, 'topic-created');

  return redirect(topicOverviewPath(result.data.topic.id));
}

/**
 * Publishes a draft topic from its overview's Publish button, then shows the overview again with
 * a flash. Publishing a topic that is already live, from a second submit, changes nothing. A topic
 * retired since the page was shown is refused, and the flash says so.
 */
export async function publishTopic({ context, params }: ActionFunctionArgs): Promise<Response> {
  const id = requireTopicId(params);
  const result = await context
    .get(apiContext)
    .put(
      apiPath`/api/internal/topics/${id}/status`,
      { change: 'publish' },
      topicUpdateResponseSchema,
      topicStatusErrorSchema,
    );

  setFlash(context, statusFlash(result, 'topic-published'));

  return redirect(topicOverviewPath(id));
}

/**
 * The flash after a status change: the change's own when it was made, "No changes were made" when
 * the topic already had the status, and a refusal when another admin has moved the topic since.
 */
function statusFlash(
  result: { ok: true; data: { changed: boolean } } | { ok: false },
  changed: FlashKey,
): FlashKey {
  if (!result.ok) return 'topic-status-moved';
  return result.data.changed ? changed : 'topic-unchanged';
}

/** The status a topic must have for each status page to ask about it, and the page's flash. */
const STATUS_CHANGES: Record<StatusChange, { from: TopicStatus; flash: FlashKey }> = {
  retire: { from: 'live', flash: 'topic-retired' },
  unretire: { from: 'retired', flash: 'topic-unretired' },
};

export interface StatusChangePageData {
  topic: Pick<TopicAdminDetail, 'id' | 'title'>;
}

/**
 * The loader for the retire or unretire page. A topic whose status no longer allows the change,
 * because another admin has made it since, goes back to its overview, which shows where it now
 * stands.
 */
export function loadTopicStatusChange(change: StatusChange) {
  return async ({ context, params }: LoaderFunctionArgs): Promise<StatusChangePageData> => {
    const id = requireTopicId(params);
    const topic = await context
      .get(apiContext)
      .get(apiPath`/api/internal/topics/${id}`, topicAdminDetailSchema);

    if (topic.status !== STATUS_CHANGES[change].from) throw redirect(topicOverviewPath(id));

    return { topic: { id: topic.id, title: topic.title } };
  };
}

export interface StatusChangeFailure {
  fieldErrors: { confirm: string };
}

/**
 * Retires or unretires the topic on Yes, and returns to its overview on Yes or No. With neither
 * chosen, the page asks again. A topic whose status no longer allows the change returns to its
 * overview with nothing changed and a flash that says so.
 */
export function changeTopicStatus(change: StatusChange) {
  return async ({
    context,
    params,
    request,
  }: ActionFunctionArgs): Promise<StatusChangeFailure | Response> => {
    const id = requireTopicId(params);
    const answer = readStatusChangeForm(await request.formData());

    if (answer === undefined) return { fieldErrors: { confirm: statusChangeUnanswered(change) } };

    if (answer === 'yes') {
      const result = await context
        .get(apiContext)
        .put(
          apiPath`/api/internal/topics/${id}/status`,
          { change },
          topicUpdateResponseSchema,
          topicStatusErrorSchema,
        );

      setFlash(context, statusFlash(result, STATUS_CHANGES[change].flash));
    }

    return redirect(topicOverviewPath(id));
  };
}

export interface SubtopicPageData {
  topic: Pick<TopicOverview, 'id' | 'title'>;
  subtopic: SubtopicAdmin;
}

/**
 * The sub-topic a rename or remove page is about, read from its topic's overview. A sub-topic
 * the topic does not have is not found.
 */
export async function loadAdminSubtopic({
  context,
  params,
}: LoaderFunctionArgs): Promise<SubtopicPageData> {
  const id = requireTopicId(params);
  const subtopicId = requireSubtopicId(params);
  const topic = await context
    .get(apiContext)
    .get(apiPath`/api/internal/topics/${id}`, topicOverviewSchema);
  const subtopic = topic.subtopics.find((candidate) => candidate.id === subtopicId);

  if (subtopic === undefined) throw new Response('Not Found', { status: 404 });

  return { topic: { id: topic.id, title: topic.title }, subtopic };
}

/**
 * The topic a new sub-topic is added to, for the add page's back link. An unknown topic is not
 * found.
 */
export async function loadTopicForNewSubtopic({ context, params }: LoaderFunctionArgs) {
  const id = requireTopicId(params);
  const topic = await context
    .get(apiContext)
    .get(apiPath`/api/internal/topics/${id}`, topicAdminDetailSchema);

  return { topic: { id: topic.id, title: topic.title } };
}

/** Shown when a rename is rejected because someone changed the sub-topic after the page loaded. */
export const SUBTOPIC_CHANGED =
  'Someone else has changed this sub-topic since you opened this page. Your changes have not been saved. Select Continue to save them and replace their changes.';

/** Adds the sub-topic, then returns to the topic's Sub-topics tab with a flash. */
export async function createSubtopic({
  context,
  params,
  request,
}: ActionFunctionArgs): Promise<SaveTopicFailure | Response> {
  const id = requireTopicId(params);
  const formData = await request.formData();
  const submission = parseSubtopicForm(formData);

  if (!submission.ok) {
    return { values: readTopicForm(formData), fieldErrors: submission.fieldErrors };
  }

  const result = await context
    .get(apiContext)
    .post(
      apiPath`/api/internal/topics/${id}/subtopics`,
      submission.values,
      subtopicCreateResponseSchema,
      topicUpdateErrorSchema,
    );

  if (!result.ok) {
    return { values: readTopicForm(formData), ...formRefusal(result.error) };
  }

  setFlash(context, 'subtopic-added');

  return redirect(subtopicsTabPath(id));
}

/**
 * Renames the sub-topic against the version the page was shown, then returns to the topic's
 * Sub-topics tab with a flash. If the sub-topic has changed since, nothing is saved.
 */
export const saveSubtopic = versionedAction(
  async ({ context, params }, { formData, version }): Promise<SaveTopicFailure | Response> => {
    const id = requireTopicId(params);
    const subtopicId = requireSubtopicId(params);
    const submission = parseSubtopicForm(formData);

    if (!submission.ok) {
      return { values: readTopicForm(formData), fieldErrors: submission.fieldErrors };
    }

    const result = await context
      .get(apiContext)
      .put(
        apiPath`/api/internal/topics/${id}/subtopics/${subtopicId}`,
        { ...submission.values, version },
        subtopicUpdateResponseSchema,
        topicUpdateErrorSchema,
      );

    if (!result.ok) {
      const values = readTopicForm(formData);

      return result.error.error === 'changed'
        ? { values, fieldErrors: {}, formError: SUBTOPIC_CHANGED, version: result.error.version }
        : { values, ...formRefusal(result.error) };
    }

    setFlash(context, result.data.changed ? 'subtopic-renamed' : 'topic-unchanged');

    return redirect(subtopicsTabPath(id));
  },
);

export interface RemoveSubtopicFailure {
  fieldErrors: { remove: string };
}

/**
 * Removes the sub-topic on Yes, and returns to the topic's Sub-topics tab on Yes or No. With
 * neither chosen, the page asks again.
 */
export async function removeSubtopic({
  context,
  params,
  request,
}: ActionFunctionArgs): Promise<RemoveSubtopicFailure | Response> {
  const id = requireTopicId(params);
  const subtopicId = requireSubtopicId(params);
  const answer = readRemoveSubtopicForm(await request.formData());

  if (answer === undefined) return { fieldErrors: { remove: REMOVE_SUBTOPIC_UNANSWERED } };

  if (answer === 'yes') {
    try {
      await context
        .get(apiContext)
        .delete(
          apiPath`/api/internal/topics/${id}/subtopics/${subtopicId}`,
          subtopicDeleteErrorSchema,
        );
    } catch (error) {
      // Gone already, by a second submit or another admin: the outcome asked for, so carry on.
      if (!(error instanceof Response && error.status === 404)) throw error;
    }
    setFlash(context, 'subtopic-removed');
  }

  return redirect(subtopicsTabPath(id));
}
