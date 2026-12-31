// No @fphd/ui imports here, so the rows unit-test without the components' jsdom.
import {
  type AgesField,
  type BenchmarkingField,
  type CalculationField,
  type ConfidenceIntervalsField,
  type DataValueChangeKind,
  type DefinitionAndRationaleField,
  type FormatAndSourcesField,
  INDICATOR_TASK_TITLES,
  type IndicatorTaskKey,
  type JustificationsField,
  type OtherCommentsField,
  type OtherNotesAndCaveatsField,
  type PeriodTypeField,
  type ResearchLinkChangeField,
  type SexGenderAndEthnicityField,
  type TaggingField,
  type UpdateChange,
  type UpdateChangePart,
  type UpdateFrequencyField,
  type ValueTypeAndUnitsField,
  type VarianceAndQualityField,
} from '@fphd/internal-api-features/contract';

import { taskGroups } from '../indicator-tasks.ts';
import { type DiffRun, wordDiff } from './word-diff.ts';

/** One changed answer under a section: its label, then its words added and removed, or its value. */
export interface ChangeLine {
  /** What the answer is called, where its section asks more than one question. */
  label: string | null;
  change: { kind: 'diff'; runs: DiffRun[] } | { kind: 'text'; text: string };
}

/** A row of the Section and Changes table under an update's History entry. */
export interface ChangeRow {
  section: string;
  lines: ChangeLine[];
}

/** The fields each section asks, which name its changed answers. */
interface SectionFields {
  'definition-and-rationale': DefinitionAndRationaleField;
  'period-type': PeriodTypeField;
  'format-and-sources': FormatAndSourcesField;
  calculation: CalculationField;
  'confidence-intervals': ConfidenceIntervalsField;
  'update-frequency': UpdateFrequencyField;
  'value-type-and-units': ValueTypeAndUnitsField;
  'other-notes-and-caveats': OtherNotesAndCaveatsField;
  'variance-and-quality': VarianceAndQualityField;
  justifications: JustificationsField;
  'other-comments': OtherCommentsField;
  benchmarking: BenchmarkingField;
  'sex-gender-and-ethnicity': SexGenderAndEthnicityField;
  ages: AgesField;
  tagging: TaggingField;
  'research-and-statistics-links': ResearchLinkChangeField;
}

/**
 * What each answer is called under its section, in the prototype's words where it has them. A
 * section that asks one question names it by the section alone, so it has no labels here.
 */
const PART_LABELS: { readonly [Task in keyof SectionFields]: Record<SectionFields[Task], string> } =
  {
    'definition-and-rationale': { definition: 'Definition', rationale: 'Rationale' },
    'period-type': {
      timePeriods: 'Time periods',
      multipleYearsCount: 'Number of years',
      multipleYearsYearType: 'Year type of periods of more than 1 year',
      multipleYearsEndDay: 'Year end day of periods of more than 1 year',
      multipleYearsEndMonth: 'Year end month of periods of more than 1 year',
      yearType: 'Year type of single years',
      yearEndDay: 'Year end day of single years',
      yearEndMonth: 'Year end month of single years',
      dateRangeStartDay: 'Date range start day',
      dateRangeStartMonth: 'Date range start month',
      dateRangeEndDay: 'Date range end day',
      dateRangeEndMonth: 'Date range end month',
      periodsRolling: 'Rolling time periods',
      rollingFrequency: 'Rolling frequency',
      valuesCumulative: 'Cumulative values',
      publishedFrom: 'Show data from',
    },
    'format-and-sources': {
      hasNumeratorDenominator: 'Has a numerator and denominator',
      numeratorSources: 'Numerator data providers and sources',
      numeratorDefinition: 'Numerator definition',
      numeratorDisclosureControl: 'Numerator disclosure control',
      numeratorDisclosureControlDetail: 'Numerator disclosure control detail',
      denominatorSources: 'Denominator data providers and sources',
      denominatorDefinition: 'Denominator definition',
      denominatorDisclosureControl: 'Denominator disclosure control',
      denominatorDisclosureControlDetail: 'Denominator disclosure control detail',
      dataValues: 'Data values',
    },
    calculation: {
      standardMethodUsed: 'Standard method used',
      methodology: 'Methodology',
      calculatedBy: 'Who calculated the indicator',
      calculatedByDetail: 'Other organisations',
    },
    'confidence-intervals': {
      ciMethodId: 'Confidence interval method',
      hasCiMethodModifications: 'Modifications to the method',
      ciMethodModificationsDetail: 'Description of the modifications',
      ciMethodDetail: 'Detail of the other method',
    },
    'update-frequency': {
      updateFrequency: 'Update frequency',
      updateFrequencyYears: 'Number of years',
      updateFrequencyText: 'Other frequency',
      noFixedFrequencyReason: 'Reason',
      noLongerUpdatedReason: 'Reason',
    },
    'value-type-and-units': {
      valueTypeId: 'Value type',
      standardPopulation: 'Standard population',
      standardPopulationOther: 'Other standard population',
      referencePopulation: 'Reference population',
      hasCount: 'Is there a count',
      countMeasure: 'What the count is measuring',
      countMeasureDetail: 'Other count measure',
      countIsEstimate: 'Count is an estimate',
      ratePer: 'Number the rate is per',
      rateObject: 'Object the rate is per',
      rateObjectDetail: 'Other rate object',
      valueSameAsCount: 'Value measuring the same thing as the count',
      valueMeasure: 'What the value is measuring',
      valueMeasureDetail: 'Other value measure',
      gapObject: 'Object the gap is the difference of',
      gapObjectDetail: 'Other gap object',
      ratioFormat: 'Number or percentage',
    },
    'other-notes-and-caveats': {
      hasDataQualityIssues: 'Data quality issues',
      hasCaveats: 'Caveats needed',
      caveatsDetail: 'Caveats',
      hasOtherNotes: 'Additional interpretation notes needed',
      otherNotesDetail: 'Additional interpretation notes',
    },
    'variance-and-quality': {
      variation: 'How the indicator varies',
      qualityAssurance: 'Quality assurance done',
      sourceDataIssuesDetail: 'Data quality improvement notes',
    },
    justifications: {
      ciMethodJustification: 'Confidence interval method',
      dataSourcesJustification: 'Data sources',
      inequalitiesIncluded: 'Health inequalities',
      hasExclusions: 'Exclusions made',
      exclusionsDetail: 'Exclusions',
      hasAutomation: 'Automation tools used',
      automationDetail: 'Automation tools detail',
      noAutomationReason: 'Automation tools reason not used',
    },
    'other-comments': {
      sponsorsAndStakeholders: 'Sponsors',
      hasReviewerComments: 'Has additional comments',
      reviewerCommentsDetail: 'Comments',
    },
    benchmarking: {
      hasGoalBenchmark: 'Policy goal benchmark',
      goals: 'Policy goals',
    },
    'sex-gender-and-ethnicity': {
      demographics: 'What was collected',
      sexes: 'Sexes',
      genders: 'Genders',
      ethnicGroups: 'Ethnicities',
    },
    ages: {
      ageType: 'Ages included',
      ageRanges: 'Age ranges',
      specificAge: 'Specific age',
      specificAgeUnit: 'Specific age periods',
      ageDetail: 'Other ages',
    },
    tagging: {
      topicIds: 'Topics',
      subtopicIds: 'Subtopics',
      indicatorTypeIds: 'Indicator types',
      hasFramework: 'Framework',
      frameworkIds: 'Frameworks',
      phofIndicatorNumber: 'PHOF indicator number',
      hasLifeStage: 'Life stage',
      lifeStageIds: 'Life stages',
      hasRiskFactor: 'Risk factor',
      riskFactorIds: 'Risk factors',
      hasOfficialStatistics: 'Official statistics designation',
      officialStatisticsDesignation: 'Designation',
    },
    'research-and-statistics-links': {
      researchLinksAdded: 'Links added',
      researchLinksRemoved: 'Links removed',
    },
  };

/** The label of a changed answer, where its section asks more than one question. */
function partLabel(task: IndicatorTaskKey, field: string): string | null {
  if (!Object.hasOwn(PART_LABELS, task)) return null;
  const labels: Readonly<Record<string, string>> = PART_LABELS[task as keyof SectionFields];
  return Object.hasOwn(labels, field) ? (labels[field] ?? null) : null;
}

/** The update summary's two answers, which each have a row of their own. */
const SUMMARY_SECTIONS: Readonly<Record<string, string>> = {
  updateSummary: 'Update summary',
  updateSummaryForReviewers: 'Additional summary information for internal reviewers',
};

const dataValues = new Intl.NumberFormat('en-GB');

/** What an update's upload did to its data values, after "3 data values". */
const DATA_VALUE_CHANGES: Record<DataValueChangeKind, string> = {
  data_values_replaced: 'replaced',
  data_values_added: 'added',
  data_values_revised: 'revised',
  data_values_corrected: 'corrected',
  data_values_removed: 'removed',
};

function dataValueText(kind: DataValueChangeKind, count: number): string {
  const values = count === 1 ? 'data value' : 'data values';
  return `${dataValues.format(count)} ${values} ${DATA_VALUE_CHANGES[kind]}`;
}

function changeOf(part: UpdateChangePart): ChangeLine['change'] {
  switch (part.kind) {
    case 'text':
      return { kind: 'diff', runs: wordDiff(part.before, part.after) };
    case 'value':
      return { kind: 'text', text: part.value ?? 'None' };
    default:
      return { kind: 'text', text: dataValueText(part.kind, part.count) };
  }
}

function lineOf(task: IndicatorTaskKey, part: UpdateChangePart): ChangeLine {
  const label = 'count' in part ? null : partLabel(task, part.field);
  return { label, change: changeOf(part) };
}

/** Every task, in the order an update's task list shows them. */
const TASK_ORDER: readonly IndicatorTaskKey[] = taskGroups(true).flatMap(({ tasks }) =>
  tasks.map(({ key }) => key),
);

/** The update summary's answers, each a row of its own. */
function summaryRows(parts: readonly UpdateChangePart[]): ChangeRow[] {
  return parts.flatMap((part) =>
    part.kind === 'value'
      ? [
          {
            section: SUMMARY_SECTIONS[part.field] ?? part.field,
            lines: [{ label: null, change: changeOf(part) }],
          },
        ]
      : [],
  );
}

/**
 * The rows of an update's Section and Changes table, in task list order. Each changed task is a
 * row of its changed answers, and the update summary gives a row to each of its answers.
 */
export function updateChangeRows(changes: readonly UpdateChange[]): ChangeRow[] {
  return [...changes]
    .sort((a, b) => TASK_ORDER.indexOf(a.task) - TASK_ORDER.indexOf(b.task))
    .flatMap(({ task, parts }) =>
      task === 'update-summary'
        ? summaryRows(parts)
        : [
            {
              section: INDICATOR_TASK_TITLES[task],
              lines: parts.map((part) => lineOf(task, part)),
            },
          ],
    );
}
