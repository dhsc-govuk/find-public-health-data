import type { SubtopicAdmin, TopicIndicator } from '@fphd/internal-api-features/contract';

import type { FormRefusal } from '../form/form-refusal.ts';
import { type ListIntent, readListIntent } from '../form/list-form.ts';

/** The tag page's selects: the indicator to add, and the sub-topic to place it under. */
export type TagIndicatorsField = 'addIndicator' | 'addSubtopic';

/** The hidden fields that carry each indicator added so far, in the order added. */
export const TAGGED_INDICATOR_FIELD = 'taggedIndicator';
export const TAGGED_SUBTOPIC_FIELD = 'taggedSubtopic';

/** The sub-topic select's answer for an indicator placed under none of the topic's sub-topics. */
export const NO_SUBTOPIC = 'none';

export const SELECT_INDICATOR = 'Select an indicator';
export const SELECT_SUBTOPIC = 'Select a sub-topic, or No sub-topic';

/** An indicator added to the list, with its sub-topic, or null for none. */
export interface PendingTag {
  indicatorId: string;
  subtopicId: string | null;
}

export interface TagIndicatorsValues {
  tags: PendingTag[];
  addIndicator: string;
  addSubtopic: string;
}

export interface TagIndicatorsState extends FormRefusal<TagIndicatorsField> {
  values: TagIndicatorsValues;
}

/** What the tag page offers: the published indicators the topic lacks, and its sub-topics. */
export interface TagIndicatorsChoices {
  taggable: readonly TopicIndicator[];
  subtopics: readonly Pick<SubtopicAdmin, 'id' | 'title'>[];
}

const NO_CHOICE = { addIndicator: '', addSubtopic: '' };

export const NO_TAGS: TagIndicatorsValues = { tags: [], ...NO_CHOICE };

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** The button that sent the tag page, and the list and choices it carried. */
export function readTagIndicatorsForm(formData: FormData): {
  intent: ListIntent;
  values: TagIndicatorsValues;
} {
  const subtopicIds = formData.getAll(TAGGED_SUBTOPIC_FIELD);
  const tags = formData.getAll(TAGGED_INDICATOR_FIELD).flatMap((indicatorId, index) => {
    const subtopicId = subtopicIds[index];
    return typeof indicatorId === 'string' && indicatorId !== ''
      ? [
          {
            indicatorId,
            subtopicId: typeof subtopicId === 'string' && subtopicId !== '' ? subtopicId : null,
          },
        ]
      : [];
  });

  return {
    intent: readListIntent(formData),
    values: {
      tags,
      addIndicator: text(formData, 'addIndicator'),
      addSubtopic: text(formData, 'addSubtopic'),
    },
  };
}

/**
 * The indicators the select offers: those the topic lacks, less those already added. An
 * indicator tagged by someone else since the page was shown is no longer offered.
 */
export function indicatorsOffered(
  taggable: readonly TopicIndicator[],
  tags: readonly PendingTag[],
): TopicIndicator[] {
  return taggable.filter(({ id }) => !tags.some(({ indicatorId }) => indicatorId === id));
}

/**
 * The list as the page shows it and Continue saves it: the indicators still taggable, each with
 * a sub-topic the topic still has. A row the page no longer offers is left out.
 */
export function tagsOffered(
  tags: readonly PendingTag[],
  { taggable, subtopics }: TagIndicatorsChoices,
): PendingTag[] {
  return tags.filter(
    ({ indicatorId, subtopicId }) =>
      taggable.some(({ id }) => id === indicatorId) &&
      (subtopicId === null || subtopics.some(({ id }) => id === subtopicId)),
  );
}

/**
 * Adds the chosen indicator, under the chosen sub-topic when the topic has any, and clears both
 * selects for the next. Refused, with the choices kept, for an indicator the page does not offer
 * or a sub-topic question left unanswered.
 */
export function withIndicatorAdded(
  values: TagIndicatorsValues,
  choices: TagIndicatorsChoices,
): TagIndicatorsState {
  const tags = tagsOffered(values.tags, choices);
  const kept = { ...values, tags };
  const offered = indicatorsOffered(choices.taggable, tags).some(
    ({ id }) => id === values.addIndicator,
  );
  const placed =
    choices.subtopics.length === 0 ||
    values.addSubtopic === NO_SUBTOPIC ||
    choices.subtopics.some(({ id }) => id === values.addSubtopic);

  const fieldErrors = {
    ...(offered ? {} : { addIndicator: SELECT_INDICATOR }),
    ...(placed ? {} : { addSubtopic: SELECT_SUBTOPIC }),
  };
  if (Object.keys(fieldErrors).length > 0) return { values: kept, fieldErrors };

  const subtopicId =
    choices.subtopics.length === 0 || values.addSubtopic === NO_SUBTOPIC
      ? null
      : values.addSubtopic;

  return {
    values: { tags: [...tags, { indicatorId: values.addIndicator, subtopicId }], ...NO_CHOICE },
    fieldErrors: {},
  };
}

/**
 * Removes the indicator at `index` from the list as the page drew it, which is the list it sent,
 * before leaving out any row the page no longer offers, so that dropping one cannot move the
 * index onto another row.
 */
export function withIndicatorRemoved(
  values: TagIndicatorsValues,
  index: number,
  choices: TagIndicatorsChoices,
): TagIndicatorsState {
  const tags = tagsOffered(
    values.tags.filter((_tag, at) => at !== index),
    choices,
  );
  return { values: { ...values, tags }, fieldErrors: {} };
}

/**
 * The list Continue saves: an indicator chosen but not yet added is taken in, as Add would, so a
 * user who chooses one and presses Continue tags it. With nothing chosen, the list as it stands.
 */
export function withChosenIndicatorTakenIn(
  values: TagIndicatorsValues,
  choices: TagIndicatorsChoices,
): TagIndicatorsState {
  if (values.addIndicator === '') {
    return { values: { ...values, tags: tagsOffered(values.tags, choices) }, fieldErrors: {} };
  }
  return withIndicatorAdded(values, choices);
}
