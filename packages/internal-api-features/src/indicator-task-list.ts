import { isDeepStrictEqual } from 'node:util';

import { draftTaskKeys } from '@fphd/utils/indicator-task-key';

import {
  agesSection,
  benchmarkingSection,
  type CiMethodKind,
  calculationSectionFor,
  confidenceIntervalsSectionFor,
  definitionAndRationaleSection,
  formatAndSourcesSection,
  type IndicatorSection,
  type IndicatorTaskKey,
  type IndicatorTaskList,
  type IndicatorTaskListReview,
  type IndicatorTaskStatus,
  type IndicatorTaskStatuses,
  justificationsSection,
  otherCommentsSection,
  otherNotesAndCaveatsSection,
  periodTypeSection,
  polaritySection,
  publishingDateSection,
  researchLinksSectionFor,
  revisionKindSchema,
  sexGenderAndEthnicitySection,
  taggingSection,
  updateFrequencySection,
  updateSummarySection,
  valueTypeAndUnitsSection,
  varianceAndQualitySection,
} from './contract.ts';
import type { IndicatorDraftVersion } from './indicator-draft-repository.ts';
import type { RevisionRoundRow } from './revision-response-repository.ts';
import type {
  IndicatorSectionColumns,
  IndicatorSectionDraft,
} from './sections/indicator-section-column-helpers.ts';
import {
  calculationColumns,
  confidenceIntervalsColumns,
  definitionAndRationaleColumns,
  justificationsColumns,
  otherCommentsColumns,
  otherNotesAndCaveatsColumns,
  periodTypeColumns,
  polarityColumns,
  publishingDateColumns,
  sexGenderAndEthnicityColumns,
  updateFrequencyColumns,
  updateSummaryColumns,
  valueTypeAndUnitsColumns,
  varianceAndQualityColumns,
} from './sections/indicator-section-columns.ts';
import {
  agesColumns,
  benchmarkingColumns,
  formatAndSourcesColumns,
  researchLinksColumns,
  taggingColumns,
} from './sections/indicator-section-list-columns.ts';

/** A version's answers to the tasks: its name, and the columns the data table and sections read. */
export type IndicatorTaskAnswers = Pick<IndicatorDraftVersion, 'name'> & IndicatorSectionDraft;

/** The draft columns the task list judges, and what its CI method asks for. */
export type IndicatorTaskListDraft = IndicatorTaskAnswers & {
  /** The kind of the draft's CI method, null while none is chosen. */
  ciMethodKind: CiMethodKind | null;
};

/** The task list as the draft's answers decide it; the route adds where it stands in review. */
export type IndicatorTaskListTasks = Omit<
  IndicatorTaskList,
  'draftUpdatedAt' | 'editable' | 'actions'
>;

export interface IndicatorTaskListSource {
  indicator: Omit<IndicatorTaskList['indicator'], 'name'>;
  draft: IndicatorTaskListDraft;
  /** The published version's answers, which an update's tasks are compared with; null with none. */
  published: IndicatorTaskAnswers | null;
  review: IndicatorTaskListReview | null;
}

/** The round that sent the draft back, as the task list shows it; null unless one has. */
export function taskListReview(
  round: RevisionRoundRow | undefined,
): IndicatorTaskListReview | null {
  const kind = revisionKindSchema.safeParse(round?.kind);

  if (round?.submissionStatus !== 'changes_requested' || !kind.success) return null;

  return {
    kind: kind.data,
    clarificationRequest: round.clarificationRequest,
    flags: round.flags,
    revisionResponse: round.revisionResponse,
  };
}

/** Whether the round's flags are all saved and its reply written, so it may be resubmitted. */
function isAnswered({ flags, revisionResponse }: IndicatorTaskListReview): boolean {
  return flags.every(({ cleared }) => cleared) && (revisionResponse ?? '').trim() !== '';
}

/** Loaded but not yet confirmed on the check page is in progress. */
function dataTableStatus({
  uploadBatchId,
  dataTableConfirmedAt,
}: Pick<IndicatorTaskListDraft, 'uploadBatchId' | 'dataTableConfirmedAt'>): IndicatorTaskStatus {
  if (dataTableConfirmedAt !== null) return 'completed';
  return uploadBatchId === null ? 'not_started' : 'in_progress';
}

/**
 * Where each task on a draft stands. A section is complete once its form would accept its answers,
 * as the draft's form asks them: an update need not say whether it adds a research link.
 */
function taskStatuses(draft: IndicatorTaskListDraft, isUpdate: boolean): IndicatorTaskStatuses {
  const complete = <Field extends string, Input, ErrorField extends string, Answers>(
    section: IndicatorSection<Field, unknown, Input, ErrorField, Answers>,
    columns: IndicatorSectionColumns<Field, never, Answers>,
  ): IndicatorTaskStatus =>
    section.schema.safeParse(section.formValues(columns.fromDraft(draft))).success
      ? 'completed'
      : 'not_started';

  // A draft is created by the page that asks for a name, so it always has one.
  return {
    name: 'completed',
    'data-table': dataTableStatus(draft),
    'definition-and-rationale': complete(
      definitionAndRationaleSection,
      definitionAndRationaleColumns,
    ),
    'period-type': complete(periodTypeSection, periodTypeColumns),
    polarity: complete(polaritySection, polarityColumns),
    'format-and-sources': complete(formatAndSourcesSection, formatAndSourcesColumns),
    // The page asks about the method only once a value type is chosen, so until then the
    // calculation cannot be complete.
    calculation:
      draft.valueTypeId === null
        ? 'not_started'
        : complete(calculationSectionFor(draft.valueTypeId), calculationColumns),
    'confidence-intervals': complete(
      confidenceIntervalsSectionFor(draft.ciMethodKind),
      confidenceIntervalsColumns,
    ),
    'update-frequency': complete(updateFrequencySection, updateFrequencyColumns),
    'value-type-and-units': complete(valueTypeAndUnitsSection, valueTypeAndUnitsColumns),
    'other-notes-and-caveats': complete(otherNotesAndCaveatsSection, otherNotesAndCaveatsColumns),
    'publishing-date': complete(publishingDateSection, publishingDateColumns),
    'variance-and-quality': complete(varianceAndQualitySection, varianceAndQualityColumns),
    justifications: complete(justificationsSection, justificationsColumns),
    'other-comments': complete(otherCommentsSection, otherCommentsColumns),
    benchmarking: complete(benchmarkingSection, benchmarkingColumns),
    'sex-gender-and-ethnicity': complete(
      sexGenderAndEthnicitySection,
      sexGenderAndEthnicityColumns,
    ),
    ages: complete(agesSection, agesColumns),
    tagging: complete(taggingSection, taggingColumns),
    'research-and-statistics-links': complete(
      researchLinksSectionFor(isUpdate),
      researchLinksColumns,
    ),
    'update-summary': complete(updateSummarySection, updateSummaryColumns),
    // An unticked box is a saved answer, so the check is complete only once it is ticked.
    'qa-confirmation': draft.qaConfirmed ? 'completed' : 'not_started',
  };
}

/**
 * The tasks an update compares with the published version, and the answers each compares. Every
 * update answers the publishing date, the update summary and the QA check afresh, so none of them
 * is compared. The data table is changed once the draft has an upload of its own that changes the
 * published data.
 */
const COMPARED_ANSWERS: Readonly<
  Record<
    Exclude<IndicatorTaskKey, 'publishing-date' | 'update-summary' | 'qa-confirmation'>,
    (version: IndicatorTaskAnswers) => unknown
  >
> = {
  name: ({ name }) => name,
  'data-table': ({ uploadBatchId }) => uploadBatchId,
  'definition-and-rationale': definitionAndRationaleColumns.fromDraft,
  'period-type': periodTypeColumns.fromDraft,
  polarity: polarityColumns.fromDraft,
  'format-and-sources': formatAndSourcesColumns.fromDraft,
  calculation: calculationColumns.fromDraft,
  'confidence-intervals': confidenceIntervalsColumns.fromDraft,
  'update-frequency': updateFrequencyColumns.fromDraft,
  'value-type-and-units': valueTypeAndUnitsColumns.fromDraft,
  'other-notes-and-caveats': otherNotesAndCaveatsColumns.fromDraft,
  'variance-and-quality': varianceAndQualityColumns.fromDraft,
  justifications: justificationsColumns.fromDraft,
  'other-comments': otherCommentsColumns.fromDraft,
  benchmarking: benchmarkingColumns.fromDraft,
  'sex-gender-and-ethnicity': sexGenderAndEthnicityColumns.fromDraft,
  ages: agesColumns.fromDraft,
  tagging: taggingColumns.fromDraft,
  // Only the links count: whether this version adds one is asked afresh by each update.
  'research-and-statistics-links': ({ researchLinks }) =>
    researchLinks.map(({ url, linkText }) => ({ url, linkText })),
};

/** The tasks whose answers on the draft differ from the published version's. */
export function changedTasks(
  draft: IndicatorTaskAnswers,
  published: IndicatorTaskAnswers | null,
): IndicatorTaskKey[] {
  if (published === null) return [];
  // An upload of the same data leaves the draft with the published data, though in its own batch.
  const compared = draft.uploadChangesData
    ? draft
    : { ...draft, uploadBatchId: published.uploadBatchId };

  return Object.entries(COMPARED_ANSWERS)
    .filter(([, answersOf]) => !isDeepStrictEqual(answersOf(compared), answersOf(published)))
    .map(([key]) => key as IndicatorTaskKey);
}

/**
 * Whether the draft's answers let it be submitted. Every task the draft has must be complete, the
 * update summary only on an update. An update must also change at least one task, because a
 * version with nothing new is not worth publishing.
 */
function isSubmittable(
  tasks: IndicatorTaskStatuses,
  changed: readonly IndicatorTaskKey[],
  isUpdate: boolean,
): boolean {
  return (
    draftTaskKeys(isUpdate).every((key) => tasks[key] === 'completed') &&
    (!isUpdate || changed.length > 0)
  );
}

/**
 * True once the draft may be submitted, as `isSubmittable` decides. `published` is the live
 * version's answers, which make the draft an update, or null for a new indicator.
 */
export function isDraftComplete(
  draft: IndicatorTaskListDraft,
  published: IndicatorTaskAnswers | null,
): boolean {
  const isUpdate = published !== null;

  return isSubmittable(taskStatuses(draft, isUpdate), changedTasks(draft, published), isUpdate);
}

/** The task list state of one draft. */
export function indicatorTaskList({
  draft,
  indicator,
  published,
  review,
}: IndicatorTaskListSource): IndicatorTaskListTasks {
  const isUpdate = indicator.indicatorStatus === 'live';
  const tasks = taskStatuses(draft, isUpdate);
  const changed = isUpdate ? changedTasks(draft, published) : [];

  return {
    indicator: { ...indicator, name: draft.name },
    isUpdate,
    canSubmit: isSubmittable(tasks, changed, isUpdate) && (review === null || isAnswered(review)),
    tasks,
    changedTasks: changed,
    review,
  };
}
