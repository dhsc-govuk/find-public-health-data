import { isDeepStrictEqual } from 'node:util';

import { INDICATOR_CALCULATED_BY_LABELS } from '@fphd/utils/calculated-by';
import {
  GAP_OBJECT_LABELS,
  MEASURE_LABELS,
  RATE_OBJECT_LABELS,
  RATE_PER_LABELS,
  RATIO_FORMAT_LABELS,
} from '@fphd/utils/counts-and-values';
import { INDICATOR_DISCLOSURE_CONTROL_LABELS } from '@fphd/utils/disclosure-control';
import { OFFICIAL_STATISTICS_DESIGNATION_LABELS } from '@fphd/utils/official-statistics';
import {
  monthName,
  ROLLING_FREQUENCY_LABELS,
  TIME_PERIOD_LABELS,
  YEAR_TYPE_LABELS,
} from '@fphd/utils/period-type';
import { type GoalPolarity, POLARITY_LABELS } from '@fphd/utils/polarity';
import {
  type GoalLowerComparison,
  type GoalUpperComparison,
  goalBandsText,
} from '@fphd/utils/policy-goal';
import {
  DEMOGRAPHIC_LABELS,
  ETHNIC_GROUP_LABELS,
  GENDER_LABELS,
  SEX_LABELS,
} from '@fphd/utils/sex-gender-and-ethnicity';
import { UPDATE_FREQUENCY_LABELS } from '@fphd/utils/update-frequency';
import { STANDARD_POPULATION_LABELS } from '@fphd/utils/value-type-and-unit';

import {
  type AgeRangeFormValues,
  agesSection,
  benchmarkingSection,
  calculationSection,
  confidenceIntervalsSection,
  DATA_VALUE_CHANGE_KINDS,
  type DataValueChangeKind,
  type DataValueFormValues,
  definitionAndRationaleSection,
  formatAndSourcesSection,
  goalValueText,
  type IndicatorSection,
  type IndicatorTaskKey,
  justificationsSection,
  otherCommentsSection,
  otherNotesAndCaveatsSection,
  type PolicyGoalFormValues,
  type ProviderSource,
  periodTypeSection,
  polaritySection,
  RESEARCH_LINK_CHANGE_FIELDS,
  type ResearchLinkChangeField,
  sexGenderAndEthnicitySection,
  taggingSection,
  type UpdateChange,
  type UpdateChangePart,
  updateChangeSchema,
  updateFrequencySection,
  valueTypeAndUnitsSection,
  varianceAndQualitySection,
} from './contract.ts';
import { changedTasks, type IndicatorTaskAnswers } from './indicator-task-list.ts';
import type { IndicatorSectionColumns } from './sections/indicator-section-column-helpers.ts';
import {
  calculationColumns,
  confidenceIntervalsColumns,
  definitionAndRationaleColumns,
  justificationsColumns,
  otherCommentsColumns,
  otherNotesAndCaveatsColumns,
  periodTypeColumns,
  polarityColumns,
  sexGenderAndEthnicityColumns,
  updateFrequencyColumns,
  valueTypeAndUnitsColumns,
  varianceAndQualityColumns,
} from './sections/indicator-section-columns.ts';
import {
  agesColumns,
  benchmarkingColumns,
  formatAndSourcesColumns,
  taggingColumns,
} from './sections/indicator-section-list-columns.ts';

/** The names of the core data an answer refers to by id, such as a CI method or a topic, by id. */
export type ReferenceNames = ReadonlyMap<string, string>;

/**
 * How the History tab shows a changed answer: free text as the words added and removed, or any
 * other answer as its new value in words, from the answer as its form holds it.
 */
type FieldDisplay = 'text' | ShownValue;

/** An answer other than free text, in words. */
type ShownValue = (value: unknown, names: ReferenceNames) => string | null;

/** A section an update can change, with how each of its fields is shown. */
interface ChangedSection {
  formValues(version: IndicatorTaskAnswers): Record<string, unknown>;
  fields: Readonly<Record<string, FieldDisplay>>;
}

function sectionOf<Field extends string, Input, Answers>(
  section: IndicatorSection<Field, unknown, Input, string, Answers>,
  columns: IndicatorSectionColumns<Field, never, Answers>,
  fields: Readonly<Record<Field, FieldDisplay>>,
): ChangedSection {
  return {
    formValues: (version) =>
      section.formValues(columns.fromDraft(version)) as Record<string, unknown>,
    fields,
  };
}

function isAnswered(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** A choice, in the words its page offers it in. */
function option(labels: Readonly<Record<string, string>>): ShownValue {
  return (value) => (isAnswered(value) ? (labels[value] ?? value) : null);
}

/** Every choice of a list, in the words its page offers them in, or null for none. */
function options(labels: Readonly<Record<string, string>>): FieldDisplay {
  return (value) =>
    Array.isArray(value) && value.length > 0
      ? value.map((each: string) => labels[each] ?? each).join(', ')
      : null;
}

const yesNo = option({ yes: 'Yes', no: 'No' });

/** A value given in full, such as a number, as it was entered. */
const entered: FieldDisplay = (value) => (isAnswered(value) ? value : null);

/** A month entered as its number, by its name. */
const month: FieldDisplay = (value) => (isAnswered(value) ? monthName(Number(value)) : null);

/** A choice from the core data, by its name. */
const named: FieldDisplay = (value, names) =>
  isAnswered(value) ? (names.get(value) ?? value) : null;

/** Choices from the core data, by their names. */
const namedList: FieldDisplay = (value, names) =>
  Array.isArray(value) && value.length > 0
    ? value.map((id: string) => names.get(id) ?? id).join(', ')
    : null;

/** Providers of data, each with its source where it names one, as the public page shows them. */
const providerSources: ShownValue = (value, names) => {
  const sources = value as ProviderSource[];
  if (sources.length === 0) return null;
  return sources
    .map(({ providerId, sourceId }) => {
      const provider = names.get(providerId) ?? providerId;
      return sourceId === null ? provider : `${provider}: ${names.get(sourceId) ?? sourceId}`;
    })
    .join(', ');
};

const disclosureControl = option(INDICATOR_DISCLOSURE_CONTROL_LABELS);

/**
 * Each data value, numbered, with its sources, its definition and whether disclosure control was
 * applied, and how, where it was.
 */
const dataValues: FieldDisplay = (value, names) => {
  const rows = value as DataValueFormValues[];
  if (rows.length === 0) return null;
  return rows
    .map((row, index) =>
      [
        `Data value ${index + 1}`,
        providerSources(row.sources, names),
        row.definition,
        disclosureControl(row.disclosureControl, names),
        row.disclosureControlDetail,
      ]
        .filter(isAnswered)
        .join('. '),
    )
    .join('\n');
};

function ageLimit(limit: string, unit: string): string {
  return `${limit} ${unit}`.trim();
}

/** Each age range, from its lower limit to its upper one, either of which may be open. */
const ageRanges: FieldDisplay = (value) => {
  const ranges = value as AgeRangeFormValues[];
  if (ranges.length === 0) return null;
  return ranges
    .map(({ lowerLimit, lowerLimitUnit, upperLimit, upperLimitUnit }) => {
      const lower = ageLimit(lowerLimit, lowerLimitUnit);
      const upper = ageLimit(upperLimit, upperLimitUnit);
      if (upper === '') return `${lower} and over`;
      if (lower === '') return `Up to ${upper}`;
      return `${lower} to ${upper}`;
    })
    .join(', ');
};

/** Each policy goal's bands, followed by its detail where it has one. */
const policyGoals: FieldDisplay = (value) => {
  const goals = value as PolicyGoalFormValues[];
  if (goals.length === 0) return null;
  return goals
    .map((goal) => {
      const bands = goalBandsText(
        {
          lower: Number(goal.lowerValue),
          lowerComparison: goal.lowerComparison as GoalLowerComparison,
          upper: goal.upperValue === '' ? null : Number(goal.upperValue),
          upperComparison:
            goal.upperComparison === '' ? null : (goal.upperComparison as GoalUpperComparison),
          polarity: goal.polarity as GoalPolarity,
        },
        (number) => goalValueText(number) ?? '',
      );
      return goal.detail === '' ? bands : `${bands} (${goal.detail})`;
    })
    .join('; ');
};

const AGE_TYPE_LABELS = {
  all: 'All ages',
  range: 'Age range',
  specific: 'Specific age',
  other: 'Other',
};

/**
 * Each task an update can change through a section page, and how its answers are shown. The QA
 * check is not a change to the indicator, so it is not shown.
 */
const CHANGED_SECTIONS: Readonly<
  Record<
    Exclude<
      IndicatorTaskKey,
      | 'name'
      | 'data-table'
      | 'publishing-date'
      | 'update-summary'
      | 'qa-confirmation'
      | 'research-and-statistics-links'
    >,
    ChangedSection
  >
> = {
  'definition-and-rationale': sectionOf(
    definitionAndRationaleSection,
    definitionAndRationaleColumns,
    { definition: 'text', rationale: 'text' },
  ),
  'period-type': sectionOf(periodTypeSection, periodTypeColumns, {
    timePeriods: options(TIME_PERIOD_LABELS),
    multipleYearsCount: entered,
    multipleYearsYearType: option(YEAR_TYPE_LABELS),
    multipleYearsEndDay: entered,
    multipleYearsEndMonth: month,
    yearType: option(YEAR_TYPE_LABELS),
    yearEndDay: entered,
    yearEndMonth: month,
    dateRangeStartDay: entered,
    dateRangeStartMonth: month,
    dateRangeEndDay: entered,
    dateRangeEndMonth: month,
    periodsRolling: yesNo,
    rollingFrequency: option(ROLLING_FREQUENCY_LABELS),
    valuesCumulative: yesNo,
    publishedFrom: entered,
  }),
  polarity: sectionOf(polaritySection, polarityColumns, { polarity: option(POLARITY_LABELS) }),
  'format-and-sources': sectionOf(formatAndSourcesSection, formatAndSourcesColumns, {
    hasNumeratorDenominator: yesNo,
    numeratorSources: providerSources,
    numeratorDefinition: 'text',
    numeratorDisclosureControl: disclosureControl,
    numeratorDisclosureControlDetail: 'text',
    denominatorSources: providerSources,
    denominatorDefinition: 'text',
    denominatorDisclosureControl: disclosureControl,
    denominatorDisclosureControlDetail: 'text',
    dataValues,
  }),
  calculation: sectionOf(calculationSection, calculationColumns, {
    standardMethodUsed: yesNo,
    methodology: 'text',
    calculatedBy: option(INDICATOR_CALCULATED_BY_LABELS),
    calculatedByDetail: 'text',
  }),
  'confidence-intervals': sectionOf(confidenceIntervalsSection, confidenceIntervalsColumns, {
    ciMethodId: named,
    hasCiMethodModifications: yesNo,
    ciMethodModificationsDetail: 'text',
    ciMethodDetail: 'text',
  }),
  'update-frequency': sectionOf(updateFrequencySection, updateFrequencyColumns, {
    updateFrequency: option(UPDATE_FREQUENCY_LABELS),
    updateFrequencyYears: entered,
    updateFrequencyText: 'text',
    noFixedFrequencyReason: 'text',
    noLongerUpdatedReason: 'text',
  }),
  'value-type-and-units': sectionOf(valueTypeAndUnitsSection, valueTypeAndUnitsColumns, {
    valueTypeId: named,
    standardPopulation: option(STANDARD_POPULATION_LABELS),
    standardPopulationOther: 'text',
    referencePopulation: 'text',
    hasCount: yesNo,
    countMeasure: option(MEASURE_LABELS),
    countMeasureDetail: 'text',
    countIsEstimate: option({ yes: 'Count is an estimate' }),
    ratePer: option(RATE_PER_LABELS),
    rateObject: option(RATE_OBJECT_LABELS),
    rateObjectDetail: 'text',
    valueSameAsCount: yesNo,
    valueMeasure: option(MEASURE_LABELS),
    valueMeasureDetail: 'text',
    gapObject: option(GAP_OBJECT_LABELS),
    gapObjectDetail: 'text',
    ratioFormat: option(RATIO_FORMAT_LABELS),
  }),
  'other-notes-and-caveats': sectionOf(otherNotesAndCaveatsSection, otherNotesAndCaveatsColumns, {
    hasDataQualityIssues: yesNo,
    hasCaveats: yesNo,
    caveatsDetail: 'text',
    hasOtherNotes: yesNo,
    otherNotesDetail: 'text',
  }),
  'variance-and-quality': sectionOf(varianceAndQualitySection, varianceAndQualityColumns, {
    variation: 'text',
    qualityAssurance: 'text',
    sourceDataIssuesDetail: 'text',
  }),
  justifications: sectionOf(justificationsSection, justificationsColumns, {
    ciMethodJustification: 'text',
    dataSourcesJustification: 'text',
    inequalitiesIncluded: 'text',
    hasExclusions: yesNo,
    exclusionsDetail: 'text',
    hasAutomation: yesNo,
    automationDetail: 'text',
    noAutomationReason: 'text',
  }),
  'other-comments': sectionOf(otherCommentsSection, otherCommentsColumns, {
    sponsorsAndStakeholders: 'text',
    hasReviewerComments: yesNo,
    reviewerCommentsDetail: 'text',
  }),
  benchmarking: sectionOf(benchmarkingSection, benchmarkingColumns, {
    hasGoalBenchmark: yesNo,
    goals: policyGoals,
  }),
  'sex-gender-and-ethnicity': sectionOf(
    sexGenderAndEthnicitySection,
    sexGenderAndEthnicityColumns,
    {
      demographics: options(DEMOGRAPHIC_LABELS),
      sexes: options(SEX_LABELS),
      genders: options(GENDER_LABELS),
      ethnicGroups: options(ETHNIC_GROUP_LABELS),
    },
  ),
  ages: sectionOf(agesSection, agesColumns, {
    ageType: option(AGE_TYPE_LABELS),
    ageRanges,
    specificAge: entered,
    specificAgeUnit: entered,
    ageDetail: 'text',
  }),
  tagging: sectionOf(taggingSection, taggingColumns, {
    topicIds: namedList,
    subtopicIds: namedList,
    indicatorTypeIds: namedList,
    hasFramework: yesNo,
    frameworkIds: namedList,
    phofIndicatorNumber: entered,
    hasLifeStage: yesNo,
    lifeStageIds: namedList,
    hasRiskFactor: yesNo,
    riskFactorIds: namedList,
    hasOfficialStatistics: yesNo,
    officialStatisticsDesignation: option(OFFICIAL_STATISTICS_DESIGNATION_LABELS),
  }),
};

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The parts of a section that differ between the two versions, in the order its page asks. */
function sectionParts(
  { formValues, fields }: ChangedSection,
  published: IndicatorTaskAnswers,
  submitted: IndicatorTaskAnswers,
  names: ReferenceNames,
): UpdateChangePart[] {
  const before = formValues(published);
  const after = formValues(submitted);

  return Object.entries(fields)
    .filter(([field]) => !isDeepStrictEqual(before[field], after[field]))
    .map(
      ([field, display]): UpdateChangePart =>
        display === 'text'
          ? { kind: 'text', field, before: textOf(before[field]), after: textOf(after[field]) }
          : { kind: 'value', field, value: display(after[field], names) },
    );
}

type ResearchLink = IndicatorTaskAnswers['researchLinks'][number];

/** The links of `links` that `others` does not hold, by URL and link text, each by its text. */
function linksNotIn(links: readonly ResearchLink[], others: readonly ResearchLink[]): string[] {
  return links
    .filter(
      (link) => !others.some(({ url, linkText }) => url === link.url && linkText === link.linkText),
    )
    .map(({ linkText }) => linkText);
}

/** The research and statistics links the update added, and those it removed, each on a line. */
function researchLinkParts(
  published: IndicatorTaskAnswers,
  submitted: IndicatorTaskAnswers,
): UpdateChangePart[] {
  const added = linksNotIn(submitted.researchLinks, published.researchLinks);
  const removed = linksNotIn(published.researchLinks, submitted.researchLinks);

  return [
    { field: 'researchLinksAdded' satisfies ResearchLinkChangeField, links: added },
    { field: 'researchLinksRemoved' satisfies ResearchLinkChangeField, links: removed },
  ]
    .filter(({ links }) => links.length > 0)
    .map(({ field, links }) => ({ kind: 'value', field, value: links.join('\n') }));
}

/** The update summary's answers: one for the public history and one for the reviewers. */
const SUMMARY_FIELDS = ['updateSummary', 'updateSummaryForReviewers'] as const;

/** What the update gives as its summary, for the public history and for the reviewers. */
function summaryParts(submitted: IndicatorTaskAnswers): UpdateChangePart[] {
  return SUMMARY_FIELDS.map((field) => ({ field, value: submitted[field] }))
    .filter(({ value }) => (value ?? '').trim() !== '')
    .map(({ field, value }) => ({ kind: 'value', field, value }));
}

/** What the submitted version's upload holds and did, as its batch keeps them. */
export interface UploadCounts {
  rowCount: number | null;
  addedCount: number | null;
  revisedCount: number | null;
  correctedCount: number | null;
  replacedCount: number | null;
  removedCount: number | null;
}

/**
 * How many data values the update's upload changed, in each way that it changed any. An upload
 * loaded before the counts were kept replaced all the data, so it gives how many values it holds.
 */
function dataValueParts(upload: UploadCounts | undefined): UpdateChangePart[] {
  if (upload === undefined || upload.addedCount === null) {
    return [{ kind: 'data_values_replaced', count: upload?.rowCount ?? 0 }];
  }

  const counts: Record<DataValueChangeKind, number | null> = {
    data_values_replaced: upload.replacedCount,
    data_values_added: upload.addedCount,
    data_values_revised: upload.revisedCount,
    data_values_corrected: upload.correctedCount,
    data_values_removed: upload.removedCount,
  };
  return DATA_VALUE_CHANGE_KINDS.map((kind) => ({ kind, count: counts[kind] ?? 0 })).filter(
    ({ count }) => count > 0,
  );
}

/** What the submitted update changes in one task. */
function taskParts(
  task: IndicatorTaskKey,
  published: IndicatorTaskAnswers,
  submitted: IndicatorTaskAnswers,
  names: ReferenceNames,
  upload: UploadCounts | undefined,
): UpdateChangePart[] {
  switch (task) {
    case 'name':
      return [{ kind: 'text', field: 'name', before: published.name, after: submitted.name }];
    case 'data-table':
      return dataValueParts(upload);
    case 'research-and-statistics-links':
      return researchLinkParts(published, submitted);
    case 'publishing-date':
    case 'update-summary':
    case 'qa-confirmation':
      return [];
    default:
      return sectionParts(CHANGED_SECTIONS[task], published, submitted, names);
  }
}

/** Where an update's changes come from: the two versions, and what the submitted one refers to. */
export interface UpdateChangesSource {
  published: IndicatorTaskAnswers;
  submitted: IndicatorTaskAnswers;
  /** The names of the core data either version refers to, by id. */
  names: ReferenceNames;
  /** The submitted version's upload, absent while it has none. */
  upload: UploadCounts | undefined;
}

/**
 * What a submitted update changes from the published version it was opened from, task by task,
 * for its History entry. Each task lists the answers that differ, then the update's summary.
 */
export function updateChanges({
  published,
  submitted,
  names,
  upload,
}: UpdateChangesSource): UpdateChange[] {
  const changes = changedTasks(submitted, published).map((task) => ({
    task,
    parts: taskParts(task, published, submitted, names, upload),
  }));
  const summary = { task: 'update-summary' as const, parts: summaryParts(submitted) };

  return [...changes, summary].filter(({ parts }) => parts.length > 0);
}

/** Every id of core data the version's answers refer to, whose name a change may show. */
export function referencedIds(version: IndicatorTaskAnswers): string[] {
  const ids = [
    version.ciMethodId,
    version.valueTypeId,
    ...version.numeratorSources.flatMap(({ providerId, sourceId }) => [providerId, sourceId]),
    ...version.denominatorSources.flatMap(({ providerId, sourceId }) => [providerId, sourceId]),
    ...version.dataValues.flatMap(({ sources }) =>
      sources.flatMap(({ providerId, sourceId }) => [providerId, sourceId]),
    ),
    ...version.topicIds,
    ...version.subtopicIds,
    ...version.classifications.map(({ id }) => id),
  ];
  return ids.filter((id) => id !== null);
}

/** The fields an update can change in a task, which name the parts of its changes. */
function changeableFields(task: IndicatorTaskKey): readonly string[] {
  switch (task) {
    case 'name':
      return ['name'];
    case 'update-summary':
      return SUMMARY_FIELDS;
    case 'research-and-statistics-links':
      return RESEARCH_LINK_CHANGE_FIELDS;
    case 'data-table':
    case 'publishing-date':
    case 'qa-confirmation':
      return [];
    default:
      return Object.keys(CHANGED_SECTIONS[task].fields);
  }
}

function isChangeable(task: IndicatorTaskKey, part: UpdateChangePart): boolean {
  return 'count' in part ? task === 'data-table' : changeableFields(task).includes(part.field);
}

/**
 * The changes a submission stored, leaving out any whose task or field the update journey no
 * longer asks. A submission stores its changes under the task and field names of the day it was
 * submitted. A task removed or a field renamed later keeps its old name in the stored changes,
 * which the History contract would reject. A change left with no parts is left out too.
 */
export function storedUpdateChanges(stored: readonly unknown[]): UpdateChange[] {
  return stored.flatMap((each) => {
    const parsed = updateChangeSchema.safeParse(each);
    if (!parsed.success) return [];
    const { task, parts } = parsed.data;
    const changeable = parts.filter((part) => isChangeable(task, part));
    return changeable.length === 0 ? [] : [{ task, parts: changeable }];
  });
}
