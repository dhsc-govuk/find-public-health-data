import { isOneOf } from './is-one-of.ts';

/** The tasks a publisher completes on an indicator's draft: the name, the data table and each section. */
export const INDICATOR_TASK_KEYS = [
  'name',
  'data-table',
  'definition-and-rationale',
  'polarity',
  'format-and-sources',
  'calculation',
  'confidence-intervals',
  'update-frequency',
  'value-type-and-units',
  'period-type',
  'other-notes-and-caveats',
  'publishing-date',
  'variance-and-quality',
  'justifications',
  'other-comments',
  'benchmarking',
  'sex-gender-and-ethnicity',
  'ages',
  'tagging',
  'research-and-statistics-links',
  'update-summary',
  'qa-confirmation',
] as const;

export type IndicatorTaskKey = (typeof INDICATOR_TASK_KEYS)[number];

/** The tasks only an update to a live indicator has, which a new indicator's draft never shows. */
const UPDATE_TASK_KEYS = ['update-summary'] as const satisfies readonly IndicatorTaskKey[];

/** The tasks a draft has: every task on an update, and all but the update's own on a new one. */
export function draftTaskKeys(isUpdate: boolean): readonly IndicatorTaskKey[] {
  return isUpdate
    ? INDICATOR_TASK_KEYS
    : INDICATOR_TASK_KEYS.filter((key) => !isOneOf(UPDATE_TASK_KEYS, key));
}

/**
 * The tasks a reviewer reads rather than flags: the notes for reviewers' sections, and the team's
 * QA check, which only the publisher's team can answer.
 */
const UNFLAGGABLE_TASK_KEYS = [
  'variance-and-quality',
  'justifications',
  'other-comments',
  'qa-confirmation',
] as const satisfies readonly IndicatorTaskKey[];

type UnflaggableTaskKey = (typeof UNFLAGGABLE_TASK_KEYS)[number];

export type FlaggableTaskKey = Exclude<IndicatorTaskKey, UnflaggableTaskKey>;

/**
 * Whether a reviewer may flag the task: any but the notes for reviewers and the QA check. The
 * update summary is flaggable only on an update, which alone has that task.
 */
export function isFlaggable(key: IndicatorTaskKey): key is FlaggableTaskKey {
  return !isOneOf(UNFLAGGABLE_TASK_KEYS, key);
}

/** The tasks a reviewer may flag for revision, as `isFlaggable` decides. */
export const FLAGGABLE_TASK_KEYS: readonly FlaggableTaskKey[] =
  INDICATOR_TASK_KEYS.filter(isFlaggable);

/** Whether a response may flag the task on a draft: the update's own tasks only on an update. */
export function isFlaggableOn(key: FlaggableTaskKey, isUpdate: boolean): boolean {
  return isUpdate || !isOneOf(UPDATE_TASK_KEYS, key);
}
