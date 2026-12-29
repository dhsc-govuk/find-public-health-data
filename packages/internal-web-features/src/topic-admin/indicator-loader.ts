// No @fphd/ui imports here, so the loaders unit-test without the jsdom the components need.
import {
  indicatorIdSchema,
  type TopicTaggedIndicator,
  topicIndicatorHighlightErrorSchema,
  topicIndicatorHighlightedSchema,
  topicIndicatorListSchema,
  topicIndicatorsTaggedSchema,
  topicIndicatorTagErrorSchema,
  topicIndicatorUntagErrorSchema,
  topicOverviewSchema,
  topicTaggedIndicatorListSchema,
} from '@fphd/internal-api-features/contract';
import { apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { setFlash } from '@fphd/web-server/flash';
import { notFound } from '@fphd/web-server/not-found';
import { type ActionFunctionArgs, type LoaderFunctionArgs, redirect } from 'react-router';
import { type ListFocus, withListFocus } from '../form/list-form.ts';
import { type FlashKey, requireTopicId } from './loader.ts';
import { indicatorsTabPath } from './paths.ts';
import {
  NO_TAGS,
  readTagIndicatorsForm,
  type TagIndicatorsChoices,
  type TagIndicatorsState,
  type TagIndicatorsValues,
  tagsOffered,
  withChosenIndicatorTakenIn,
  withIndicatorAdded,
  withIndicatorRemoved,
} from './tag-form.ts';

/** Shown when a tag is refused because the page's choices changed after it loaded. */
export const TAG_CHOICES_CHANGED =
  'Someone else has changed this topic or its indicators since you opened this page. Check the list and select Continue again.';

export interface TagIndicatorsPageData extends TagIndicatorsChoices {
  topic: { id: string; title: string };
  values: TagIndicatorsValues;
}

/** The topic, its sub-topics and the published indicators it could be given. */
async function tagChoices({ context, params }: Pick<LoaderFunctionArgs, 'context' | 'params'>) {
  const id = requireTopicId(params);
  const api = context.get(apiContext);
  const [topic, { indicators }] = await Promise.all([
    api.get(apiPath`/api/internal/topics/${id}`, topicOverviewSchema),
    api.get(apiPath`/api/internal/topics/${id}/taggable-indicators`, topicIndicatorListSchema),
  ]);

  return {
    topic: { id: topic.id, title: topic.title },
    subtopics: topic.subtopics.map(({ id: subtopicId, title }) => ({ id: subtopicId, title })),
    taggable: indicators,
  };
}

/** The tag page with nothing added yet. */
export async function loadTagIndicators(args: LoaderFunctionArgs): Promise<TagIndicatorsPageData> {
  return { ...(await tagChoices(args)), values: NO_TAGS };
}

export interface TagIndicatorsFailure extends TagIndicatorsState {
  /** The choices as they now stand, which the page shows in place of those it loaded with. */
  choices: TagIndicatorsChoices;
  /** Set after an Add or a Remove, which return focus to the indicator select. */
  focus?: ListFocus;
}

/**
 * Each Add and Remove is a button of its own, which changes the list and re-renders the page
 * without saving: the list travels in the form until Continue saves it, taking in an indicator
 * chosen but not yet added. Continue with an empty list returns to the Indicators tab with nothing
 * changed. When a row in the list is no longer offered, because another admin has tagged its
 * indicator or removed its sub-topic, the page shows the list without it and says why, and
 * Continue saves nothing, as when the API refuses the tags, so no row is dropped unseen.
 */
export async function submitTagIndicators(
  args: ActionFunctionArgs,
): Promise<TagIndicatorsFailure | Response> {
  const id = requireTopicId(args.params);
  const { intent, values } = readTagIndicatorsForm(await args.request.formData());
  const { taggable, subtopics } = await tagChoices(args);
  const choices = { taggable, subtopics };

  if (intent.to !== 'continue') {
    const changed =
      intent.to === 'add'
        ? withIndicatorAdded(values, choices)
        : withIndicatorRemoved(values, intent.index, choices);
    const kept =
      intent.to === 'add' ? values.tags : values.tags.filter((_, at) => at !== intent.index);
    const dropped = tagsOffered(kept, choices).length < kept.length;
    const state = dropped ? { ...changed, formError: TAG_CHOICES_CHANGED } : changed;
    return { ...withListFocus(state, intent, 'picker', state.values.tags.length), choices };
  }

  const offered = tagsOffered(values.tags, choices);
  if (offered.length < values.tags.length) {
    return choicesChanged({ ...values, tags: offered }, choices);
  }

  const taken = withChosenIndicatorTakenIn(values, choices);
  if (Object.keys(taken.fieldErrors).length > 0) return { ...taken, choices };
  if (taken.values.tags.length === 0) return redirect(indicatorsTabPath(id));

  const result = await args.context
    .get(apiContext)
    .post(
      apiPath`/api/internal/topics/${id}/indicators`,
      { tags: taken.values.tags },
      topicIndicatorsTaggedSchema,
      topicIndicatorTagErrorSchema,
    );

  if (!result.ok) {
    const now = await tagChoices(args);
    const changed = { taggable: now.taggable, subtopics: now.subtopics };
    return choicesChanged(
      { ...taken.values, tags: tagsOffered(taken.values.tags, changed) },
      changed,
    );
  }

  setFlash(args.context, taggedFlash(result.data.tagged));

  return redirect(indicatorsTabPath(id));
}

/** The page again, with the list less the rows it no longer offers, saying why. */
function choicesChanged(
  values: TagIndicatorsValues,
  choices: TagIndicatorsChoices,
): TagIndicatorsFailure {
  return { values, fieldErrors: {}, formError: TAG_CHOICES_CHANGED, choices };
}

function taggedFlash(tagged: number): FlashKey {
  if (tagged === 0) return 'topic-unchanged';
  return tagged === 1 ? 'indicator-tagged' : 'indicators-tagged';
}

function requireIndicatorId(params: LoaderFunctionArgs['params']): string {
  const id = indicatorIdSchema.safeParse(params.indicatorId);

  if (!id.success) throw notFound();

  return id.data;
}

/** A tagged indicator's own page: the untag or highlight question. */
export interface TaggedIndicatorPageData {
  topic: { id: string; title: string };
  indicator: TopicTaggedIndicator;
}

/**
 * The tagged indicator a page asks about, named as the Indicators tab names it. If another admin
 * has already untagged it, the page goes back to the tab, which shows where things stand.
 */
export async function loadTaggedIndicator({
  context: ctx,
  params,
}: LoaderFunctionArgs): Promise<TaggedIndicatorPageData> {
  const id = requireTopicId(params);
  const indicatorId = requireIndicatorId(params);
  const api = ctx.get(apiContext);
  const [topic, { indicators }] = await Promise.all([
    api.get(apiPath`/api/internal/topics/${id}`, topicOverviewSchema),
    api.get(apiPath`/api/internal/topics/${id}/indicators`, topicTaggedIndicatorListSchema),
  ]);
  const indicator = indicators.find(({ id: tagged }) => tagged === indicatorId);

  if (indicator === undefined) throw redirect(indicatorsTabPath(id));

  return { topic: { id: topic.id, title: topic.title }, indicator };
}

/**
 * The untag page's radios, its message when Continue is pressed with neither chosen, and its
 * message when the topic is the indicator's only one.
 */
export const UNTAG_FIELD = 'untag';
export const UNTAG_UNANSWERED = 'Select yes or no';
export const UNTAG_LAST_TOPIC =
  "This is the indicator's only live topic. Tag it to another live topic before untagging it from this one";

export interface UntagIndicatorFailure {
  fieldErrors: { untag: string };
}

/**
 * Untags the indicator on Yes, and returns to the topic's Indicators tab on Yes or No, saying
 * whether anything changed. With neither chosen, or when the topic is the indicator's only one,
 * the page asks again with an error.
 */
export async function untagIndicator({
  context: ctx,
  params,
  request,
}: ActionFunctionArgs): Promise<UntagIndicatorFailure | Response> {
  const id = requireTopicId(params);
  const indicatorId = requireIndicatorId(params);
  const answer = (await request.formData()).get(UNTAG_FIELD);

  if (answer !== 'yes' && answer !== 'no') return { fieldErrors: { untag: UNTAG_UNANSWERED } };

  if (answer === 'yes') {
    const result = await ctx
      .get(apiContext)
      .delete(
        apiPath`/api/internal/topics/${id}/indicators/${indicatorId}`,
        topicIndicatorUntagErrorSchema,
      );
    if (!result.ok && result.error.error === 'last_topic') {
      return { fieldErrors: { untag: UNTAG_LAST_TOPIC } };
    }
    // Otherwise refused when another admin has untagged it first, so this untag changed nothing.
    setFlash(ctx, result.ok ? 'indicator-untagged' : 'topic-unchanged');
  }

  return redirect(indicatorsTabPath(id));
}

/**
 * The highlight page's radios, the hidden field carrying the change the page asked about, and the
 * message when Continue is pressed with neither answer chosen.
 */
export const HIGHLIGHT_FIELD = 'highlight';
export const HIGHLIGHT_CHANGE_FIELD = 'change';
export const HIGHLIGHT_UNANSWERED = 'Select yes or no';

export interface HighlightIndicatorFailure {
  fieldErrors: { highlight: string };
}

/**
 * Highlights the indicator, or stops highlighting it, on Yes, as the page asked, and returns to
 * the topic's Indicators tab on Yes or No. The change asked about travels in the form, so a Yes
 * never does the opposite of what the page said if another admin changed the highlight meanwhile.
 */
export async function setIndicatorHighlight({
  context: ctx,
  params,
  request,
}: ActionFunctionArgs): Promise<HighlightIndicatorFailure | Response> {
  const id = requireTopicId(params);
  const indicatorId = requireIndicatorId(params);
  const formData = await request.formData();
  const change = formData.get(HIGHLIGHT_CHANGE_FIELD);
  const answer = formData.get(HIGHLIGHT_FIELD);

  if (change !== 'highlight' && change !== 'unhighlight') {
    throw new Response('Bad Request', { status: 400 });
  }
  if (answer !== 'yes' && answer !== 'no') {
    return { fieldErrors: { highlight: HIGHLIGHT_UNANSWERED } };
  }

  if (answer === 'yes') {
    const result = await ctx
      .get(apiContext)
      .put(
        apiPath`/api/internal/topics/${id}/indicators/${indicatorId}/highlight`,
        { highlighted: change === 'highlight' },
        topicIndicatorHighlightedSchema,
        topicIndicatorHighlightErrorSchema,
      );
    // Refused or unchanged when another admin got there first.
    const changed = result.ok && result.data.changed;
    const done = change === 'highlight' ? 'indicator-highlighted' : 'indicator-unhighlighted';
    setFlash(ctx, changed ? done : 'topic-unchanged');
  }

  return redirect(indicatorsTabPath(id));
}
