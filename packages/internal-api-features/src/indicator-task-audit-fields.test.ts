import { schema } from '@fphd/db';
import { VALUE_TYPE_IDS } from '@fphd/utils/value-type-and-unit';
import { describe, expect, it } from 'vitest';

import {
  justificationsSection,
  otherCommentsSection,
  qaConfirmationSection,
  varianceAndQualitySection,
} from './contract.ts';
import {
  changesTask,
  type SavedTaskKey,
  TASK_AUDIT_FIELDS,
} from './indicator-task-audit-fields.ts';
import {
  classificationAuditField,
  type IndicatorDraftLists,
  LIST_AUDIT_FIELDS,
} from './indicator-version-lists-repository.ts';
import type { IndicatorSectionColumns } from './sections/indicator-section-column-helpers.ts';
import {
  calculationColumns,
  confidenceIntervalsColumns,
  definitionAndRationaleColumns,
  otherNotesAndCaveatsColumns,
  periodTypeColumns,
  polarityColumns,
  publishingDateColumns,
  sexGenderAndEthnicityColumns,
  updateFrequencyColumns,
  updateSummaryColumns,
  valueTypeAndUnitsColumns,
} from './sections/indicator-section-columns.ts';
import {
  agesColumns,
  benchmarkingColumns,
  formatAndSourcesColumns,
  researchLinksColumns,
  taggingColumns,
} from './sections/indicator-section-list-columns.ts';
import {
  formatAndSources,
  publishingDate,
  tagging,
} from './sections/indicator-sections.testing.ts';
import { periodTypeAnswers } from './sections/period-type.testing.ts';

// The version's columns no task's save writes: identity, workflow, the data table and legacy ones.
const UNSAVED_COLUMNS = [
  'id',
  'indicatorId',
  'status',
  'isLocked',
  'publishedAt',
  'uploadBatchId',
  'dataTableConfirmedAt',
  'dataSourceId',
  'ciConfidenceLevel',
  'fingertipsFormatting',
  'comparatorMethodId',
  'createdAt',
  'updatedAt',
  'createdBy',
  'updatedBy',
];

// The notes for reviewers and the update summary are never flagged, but their columns are still
// a task's own.
const UNFLAGGED_FIELDS = [
  ...varianceAndQualitySection.fields.options,
  ...justificationsSection.fields.options,
  ...otherCommentsSection.fields.options,
  ...qaConfirmationSection.fields.options,
];

const columns = Object.keys(schema.indicatorVersion).filter((key) => key !== 'enableRLS');
const mapped = Object.values(TASK_AUDIT_FIELDS).flat();

/** The audit fields a save of these lists records, as `replaceLists` names them. */
function listAuditFields(lists: IndicatorDraftLists): string[] {
  return Object.entries(lists).flatMap(([list, value]) => {
    if (list === 'subtopicIds') return ['subtopicPlacements'];
    if (list === 'classificationIds') {
      return Object.keys(value ?? {}).map((dimension) =>
        classificationAuditField(dimension as Parameters<typeof classificationAuditField>[0]),
      );
    }
    return [list];
  });
}

/** The audit fields one save of `values` through `columns` records. */
function savedFields<Field extends string, Values, Answers>(
  sectionColumns: IndicatorSectionColumns<Field, Values, Answers>,
  values: Values,
): string[] {
  return [
    ...Object.keys(sectionColumns.toAttributes(values)),
    ...listAuditFields(sectionColumns.toLists?.(values) ?? {}),
  ];
}

// A valid answer to each task, every follow-up given, saved as its page saves it.
const SAVES: Readonly<Record<SavedTaskKey, () => string[]>> = {
  // The name's save writes the name, and the repository its slug.
  name: () => ['name', 'slug'],
  'definition-and-rationale': () =>
    savedFields(definitionAndRationaleColumns, { definition: 'Deaths', rationale: 'Why' }),
  polarity: () => savedFields(polarityColumns, { polarity: 'lower-is-better' }),
  'format-and-sources': () =>
    savedFields(formatAndSourcesColumns, {
      ...formatAndSources,
      hasNumeratorDenominator: 'yes',
      numeratorDisclosureControl: 'yes',
      numeratorDisclosureControlDetail: 'Suppressed under 5',
      denominatorDisclosureControl: 'not-applicable',
    }),
  calculation: () =>
    savedFields(calculationColumns, {
      standardMethodUsed: 'no',
      methodology: 'Counted',
      calculatedBy: 'other',
      calculatedByDetail: 'A university',
    }),
  'confidence-intervals': () =>
    savedFields(confidenceIntervalsColumns, {
      ciMethodId: '019fa38f-073f-764e-9ac6-1c4d03b1cb92',
      hasCiMethodModifications: 'yes',
      ciMethodModificationsDetail: 'Adjusted',
      ciMethodDetail: 'Bootstrap',
      kind: 'standard',
    }),
  'update-frequency': () =>
    savedFields(updateFrequencyColumns, {
      updateFrequency: 'no-fixed-frequency',
      updateFrequencyYears: '',
      updateFrequencyText: '',
      noFixedFrequencyReason: 'Published when the survey runs.',
      noLongerUpdatedReason: '',
    }),
  'value-type-and-units': () =>
    savedFields(valueTypeAndUnitsColumns, {
      valueTypeId: VALUE_TYPE_IDS.directlyStandardisedRate,
      standardPopulation: 'other',
      standardPopulationOther: 'England 2021',
      referencePopulation: '',
      hasCount: 'yes',
      countMeasure: 'other',
      countMeasureDetail: 'beds',
      countIsEstimate: 'yes',
      ratePer: '100000',
      rateObject: 'people',
      rateObjectDetail: '',
      valueSameAsCount: '',
      valueMeasure: '',
      valueMeasureDetail: '',
      gapObject: '',
      gapObjectDetail: '',
      ratioFormat: '',
    }),
  'period-type': () =>
    savedFields(
      periodTypeColumns,
      periodTypeAnswers({
        timePeriods: ['multiple-years', 'single-years', 'date-range'],
        multipleYearsCount: '3',
        multipleYearsYearType: 'specified-end-date',
        multipleYearsEndDay: '31',
        multipleYearsEndMonth: '3',
        yearType: 'specified-end-date',
        yearEndDay: '31',
        yearEndMonth: '3',
        dateRangeStartDay: '1',
        dateRangeStartMonth: '10',
        dateRangeEndDay: '31',
        dateRangeEndMonth: '3',
        periodsRolling: 'yes',
        rollingFrequency: 'years',
        valuesCumulative: 'yes',
        publishedFrom: '2020-01-01',
      }),
    ),
  'other-notes-and-caveats': () =>
    savedFields(otherNotesAndCaveatsColumns, {
      hasDataQualityIssues: 'yes',
      hasCaveats: 'yes',
      caveatsDetail: 'Survey data',
      hasOtherNotes: 'yes',
      otherNotesDetail: 'Revised',
    }),
  'research-and-statistics-links': () =>
    savedFields(researchLinksColumns, {
      hasResearchLink: 'yes',
      researchLinkUrl: 'https://www.gov.uk/government/statistics/example',
      researchLinkText: 'Example release',
      earlierResearchLinks: [],
    }),
  'publishing-date': () =>
    savedFields(publishingDateColumns, {
      ...publishingDate,
      scheduledPublishAt: new Date('2027-09-14T08:30:00.000Z'),
    }),
  benchmarking: () =>
    savedFields(benchmarkingColumns, {
      hasGoalBenchmark: 'yes',
      goals: [
        {
          lowerComparison: 'less-than',
          lowerValue: '1',
          upperComparison: 'more-than',
          upperValue: '2',
          polarity: 'higher-is-better',
          detail: 'An ambition',
        },
      ],
    }),
  'sex-gender-and-ethnicity': () =>
    savedFields(sexGenderAndEthnicityColumns, {
      demographics: ['sex', 'gender', 'ethnicity'],
      sexes: ['females'],
      genders: ['other'],
      ethnicGroups: ['asian'],
    }),
  ages: () =>
    savedFields(agesColumns, {
      ageType: 'range',
      ageRanges: [
        { lowerLimit: '16', lowerLimitUnit: 'years', upperLimit: '', upperLimitUnit: '' },
      ],
      specificAge: '',
      specificAgeUnit: '',
      ageDetail: '',
    }),
  tagging: () => savedFields(taggingColumns, tagging),
  'update-summary': () =>
    savedFields(updateSummaryColumns, {
      updateSummary: 'Polarity corrected.',
      updateSummaryForReviewers: 'The source changed.',
    }),
};

describe('TASK_AUDIT_FIELDS', () => {
  it.each(Object.entries(SAVES))('holds every field a %s save records', (task, saved) => {
    const fields = TASK_AUDIT_FIELDS[task as SavedTaskKey];

    expect(saved().filter((field) => !fields.includes(field))).toEqual([]);
  });

  it('names only the version columns and the lists a save replaces', () => {
    const lists: readonly string[] = LIST_AUDIT_FIELDS;

    expect(mapped.filter((field) => !columns.includes(field) && !lists.includes(field))).toEqual(
      [],
    );
  });

  it('gives each field to one task', () => {
    const all = [...mapped, ...UNFLAGGED_FIELDS];
    expect(all.filter((field, index) => all.indexOf(field) !== index)).toEqual([]);
  });

  it('covers every column a task saves', () => {
    const owned = new Set([...mapped, ...UNFLAGGED_FIELDS, ...UNSAVED_COLUMNS]);
    expect(columns.filter((column) => !owned.has(column))).toEqual([]);
  });

  it('covers every list a save replaces', () => {
    expect(LIST_AUDIT_FIELDS.filter((field) => !mapped.includes(field))).toEqual([]);
  });
});

describe('changesTask', () => {
  it('holds when a change touches one of the task’s fields', () => {
    expect(changesTask('polarity', ['polarity'])).toBe(true);
    expect(changesTask('tagging', ['classificationIds.lifeStage'])).toBe(true);
    expect(changesTask('value-type-and-units', ['standardPopulationDetail'])).toBe(true);
  });

  it('fails when the change touches only other tasks’ fields or the flag', () => {
    expect(changesTask('polarity', ['definition', 'flags'])).toBe(false);
    expect(changesTask('name', [])).toBe(false);
  });
});
