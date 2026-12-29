import { isYearType, ROLLING_FREQUENCIES, type YearType } from '@fphd/utils/period-type';
import { hasUpdateFrequencyReason } from '@fphd/utils/update-frequency';
import { standardisationOf } from '@fphd/utils/value-type-and-unit';

import {
  type Calculation,
  type CalculationField,
  type CiMethodKind,
  type ConfidenceIntervals,
  type ConfidenceIntervalsField,
  countsAndValuesOf,
  definitionAndRationaleSection,
  type IndicatorUpdateFrequency,
  justificationsQuestions,
  justificationsSection,
  type OtherComments,
  type OtherCommentsField,
  type OtherNotesAndCaveats,
  type OtherNotesAndCaveatsField,
  otherCommentsQuestions,
  otherCommentsSection,
  type PeriodType,
  type PeriodTypeAnswers,
  type PeriodTypeField,
  type PublishingDate,
  type PublishingDateField,
  type PublishingDateTimeField,
  polaritySection,
  publishingDateValues,
  type QaConfirmation,
  type QaConfirmationField,
  type SexGenderAndEthnicity,
  type SexGenderAndEthnicityAnswers,
  type SexGenderAndEthnicityField,
  UPDATE_FREQUENCY_REASON_FIELDS,
  type UpdateFrequencyField,
  type UpdateSummary,
  type UpdateSummaryField,
  type ValueTypeAndUnits,
  type ValueTypeAndUnitsField,
  type VarianceAndQuality,
  type VarianceAndQualityField,
} from '../contract.ts';
import {
  detailOf,
  type IndicatorSectionColumns,
  type OwnFieldColumns,
  sameNamedColumns,
  yesNoAnswer,
  yesNoDetailColumns,
} from './indicator-section-column-helpers.ts';

export const definitionAndRationaleColumns = sameNamedColumns(definitionAndRationaleSection.fields);

export const polarityColumns = sameNamedColumns(polaritySection.fields);

function numberText(value: number | null): string | null {
  return value === null ? null : String(value);
}

// The draft keeps the details of the chosen answer only: its number of years, its description or
// its reason. Details typed under another answer are dropped, whatever the form sent.
export const updateFrequencyColumns: IndicatorSectionColumns<
  UpdateFrequencyField,
  IndicatorUpdateFrequency
> = {
  fromDraft: ({
    updateFrequency,
    updateFrequencyYears,
    updateFrequencyText,
    updateFrequencyReason,
  }) => ({
    updateFrequency,
    updateFrequencyYears: numberText(updateFrequencyYears),
    updateFrequencyText,
    noFixedFrequencyReason: updateFrequency === 'no-fixed-frequency' ? updateFrequencyReason : null,
    noLongerUpdatedReason: updateFrequency === 'no-longer-updated' ? updateFrequencyReason : null,
  }),
  toAttributes: (answers) => ({
    updateFrequency: answers.updateFrequency,
    updateFrequencyYears:
      answers.updateFrequency === 'every-n-years' ? Number(answers.updateFrequencyYears) : null,
    updateFrequencyText: answers.updateFrequency === 'other' ? answers.updateFrequencyText : null,
    updateFrequencyReason: hasUpdateFrequencyReason(answers.updateFrequency)
      ? answers[UPDATE_FREQUENCY_REASON_FIELDS[answers.updateFrequency]]
      : null,
  }),
};

export const calculationColumns: IndicatorSectionColumns<CalculationField, Calculation> = {
  fromDraft: ({ standardMethodUsed, methodology, calculatedBy, calculatedByDetail }) => ({
    standardMethodUsed: yesNoAnswer(standardMethodUsed),
    methodology,
    calculatedBy,
    calculatedByDetail,
  }),
  // A question the page did not ask is stored unanswered. A methodology typed under No is dropped
  // once Yes is chosen, and details typed under "Other" once another organisation is chosen.
  toAttributes: ({ standardMethodUsed, methodology, calculatedBy, calculatedByDetail }) => ({
    standardMethodUsed: standardMethodUsed === '' ? null : standardMethodUsed === 'yes',
    methodology: standardMethodUsed === 'yes' || methodology === '' ? null : methodology,
    calculatedBy,
    calculatedByDetail: calculatedBy === 'other' ? calculatedByDetail : null,
  }),
};

export const valueTypeAndUnitsColumns: IndicatorSectionColumns<
  ValueTypeAndUnitsField,
  ValueTypeAndUnits
> = {
  fromDraft: (draft) => {
    const indirect =
      draft.valueTypeId !== null && standardisationOf(draft.valueTypeId) === 'indirect';

    return {
      valueTypeId: draft.valueTypeId,
      standardPopulation: draft.standardPopulation,
      standardPopulationOther: indirect ? null : draft.standardPopulationDetail,
      referencePopulation: indirect ? draft.standardPopulationDetail : null,
      hasCount: yesNoAnswer(draft.hasCount),
      countMeasure: draft.countMeasure,
      countMeasureDetail: draft.countMeasureDetail,
      // The form shows an unticked box for both no and unanswered.
      countIsEstimate: draft.countIsEstimate === true ? 'yes' : null,
      ratePer: draft.ratePer === null ? null : String(draft.ratePer),
      rateObject: draft.rateObject,
      rateObjectDetail: draft.rateObjectDetail,
      valueSameAsCount: yesNoAnswer(draft.valueSameAsCount),
      valueMeasure: draft.valueMeasure,
      valueMeasureDetail: draft.valueMeasureDetail,
      gapObject: draft.gapObject,
      gapObjectDetail: draft.gapObjectDetail,
      ratioFormat: draft.ratioFormat,
    };
  },
  // Answers the chosen value type, or the answers before them, do not ask for are cleared,
  // whatever the form sent.
  toAttributes: (answers) => {
    const standardisation = standardisationOf(answers.valueTypeId);
    const standardPopulation =
      standardisation === 'direct' && answers.standardPopulation !== ''
        ? answers.standardPopulation
        : null;

    return {
      ...countsAndValuesOf(answers),
      valueTypeId: answers.valueTypeId,
      standardPopulation,
      standardPopulationDetail:
        standardPopulation === 'other'
          ? answers.standardPopulationOther
          : standardisation === 'indirect'
            ? answers.referencePopulation
            : null,
    };
  },
};

export type ConfidenceIntervalsWithKind = ConfidenceIntervals & { kind: CiMethodKind };

export const confidenceIntervalsColumns: IndicatorSectionColumns<
  ConfidenceIntervalsField,
  ConfidenceIntervalsWithKind
> = {
  fromDraft: (draft) => ({
    ciMethodId: draft.ciMethodId,
    hasCiMethodModifications: yesNoAnswer(draft.hasCiMethodModifications),
    ciMethodModificationsDetail: draft.ciMethodModificationsDetail,
    ciMethodDetail: draft.ciMethodDetail,
  }),
  // Answers the chosen method does not ask for are cleared, whatever the form sent.
  toAttributes: ({
    ciMethodId,
    hasCiMethodModifications,
    ciMethodModificationsDetail,
    ciMethodDetail,
    kind,
  }) => {
    const modified = kind === 'standard' ? hasCiMethodModifications === 'yes' : null;

    return {
      ciMethodId,
      hasCiMethodModifications: modified,
      ciMethodModificationsDetail: modified ? ciMethodModificationsDetail : null,
      ciMethodDetail: kind === 'other' ? ciMethodDetail : null,
    };
  },
};

/** A year type the schema has accepted, with its end date only where it asks for one. */
function yearTypeAttributes(yearType: string, day: string, month: string) {
  const kept: YearType | null = isYearType(yearType) ? yearType : null;
  const endsOnDate = kept === 'specified-end-date';

  return {
    yearType: kept,
    endDay: endsOnDate ? Number(day) : null,
    endMonth: endsOnDate ? Number(month) : null,
  };
}

/** A day or month a kind of time period asks for, kept only while that kind is ticked. */
function numberIf(asked: boolean, value: string): number | null {
  return asked ? Number(value) : null;
}

export const periodTypeColumns: IndicatorSectionColumns<
  PeriodTypeField,
  PeriodType,
  PeriodTypeAnswers
> = {
  fromDraft: (draft) => ({
    timePeriods: draft.timePeriods ?? [],
    multipleYearsCount: numberText(draft.multipleYearsCount),
    multipleYearsYearType: draft.multipleYearsYearType,
    multipleYearsEndDay: numberText(draft.multipleYearsEndDay),
    multipleYearsEndMonth: numberText(draft.multipleYearsEndMonth),
    yearType: draft.yearType,
    yearEndDay: numberText(draft.yearEndDay),
    yearEndMonth: numberText(draft.yearEndMonth),
    dateRangeStartDay: numberText(draft.dateRangeStartDay),
    dateRangeStartMonth: numberText(draft.dateRangeStartMonth),
    dateRangeEndDay: numberText(draft.dateRangeEndDay),
    dateRangeEndMonth: numberText(draft.dateRangeEndMonth),
    periodsRolling: yesNoAnswer(draft.periodsRolling),
    rollingFrequency: draft.rollingFrequency,
    valuesCumulative: yesNoAnswer(draft.valuesCumulative),
    publishedFrom: draft.publishedFrom,
  }),
  // The answers of a kind of time period not ticked are cleared, whatever the form sent, as are
  // the end date of a year type that does not ask for one and the frequency of periods that do
  // not roll.
  toAttributes: (answers) => {
    const multipleYears = answers.timePeriods.includes('multiple-years');
    const singleYears = answers.timePeriods.includes('single-years');
    const dateRange = answers.timePeriods.includes('date-range');
    const multipleYearsYearType = yearTypeAttributes(
      multipleYears ? answers.multipleYearsYearType : '',
      answers.multipleYearsEndDay,
      answers.multipleYearsEndMonth,
    );
    const yearType = yearTypeAttributes(
      singleYears ? answers.yearType : '',
      answers.yearEndDay,
      answers.yearEndMonth,
    );
    const rolling = answers.periodsRolling === 'yes';

    return {
      timePeriods: answers.timePeriods,
      multipleYearsCount: numberIf(multipleYears, answers.multipleYearsCount),
      multipleYearsYearType: multipleYearsYearType.yearType,
      multipleYearsEndDay: multipleYearsYearType.endDay,
      multipleYearsEndMonth: multipleYearsYearType.endMonth,
      yearType: yearType.yearType,
      yearEndDay: yearType.endDay,
      yearEndMonth: yearType.endMonth,
      dateRangeStartDay: numberIf(dateRange, answers.dateRangeStartDay),
      dateRangeStartMonth: numberIf(dateRange, answers.dateRangeStartMonth),
      dateRangeEndDay: numberIf(dateRange, answers.dateRangeEndDay),
      dateRangeEndMonth: numberIf(dateRange, answers.dateRangeEndMonth),
      periodsRolling: rolling,
      // The schema has refused any other frequency beside rolling time periods.
      rollingFrequency: rolling
        ? (ROLLING_FREQUENCIES.find((frequency) => frequency === answers.rollingFrequency) ?? null)
        : null,
      valuesCumulative: answers.valuesCumulative === 'yes',
      publishedFrom: answers.publishedFrom || null,
    };
  },
};

// The data quality question asks for no details of its own: a yes asks for caveats instead.
export const otherNotesAndCaveatsColumns: OwnFieldColumns<
  OtherNotesAndCaveatsField,
  OtherNotesAndCaveats
> = {
  fromDraft: (draft) => ({
    hasDataQualityIssues: yesNoAnswer(draft.hasDataQualityIssues),
    hasCaveats: yesNoAnswer(draft.hasCaveats),
    caveatsDetail: draft.caveatsDetail,
    hasOtherNotes: yesNoAnswer(draft.hasOtherNotes),
    otherNotesDetail: draft.otherNotesDetail,
  }),
  toAttributes: ({
    hasDataQualityIssues,
    hasCaveats,
    caveatsDetail,
    hasOtherNotes,
    otherNotesDetail,
  }) => ({
    hasDataQualityIssues: hasDataQualityIssues === 'yes',
    hasCaveats: hasCaveats === 'yes',
    caveatsDetail: detailOf(hasCaveats, caveatsDetail),
    hasOtherNotes: hasOtherNotes === 'yes',
    otherNotesDetail: detailOf(hasOtherNotes, otherNotesDetail),
  }),
};

export const varianceAndQualityColumns: OwnFieldColumns<
  VarianceAndQualityField,
  VarianceAndQuality
> = {
  fromDraft: ({ variation, qualityAssurance, sourceDataIssuesDetail }) => ({
    variation,
    qualityAssurance,
    sourceDataIssuesDetail,
  }),
  // The improvement notes are optional, and none given is stored as none.
  toAttributes: (answers) => ({
    ...answers,
    sourceDataIssuesDetail: answers.sourceDataIssuesDetail || null,
  }),
};

export const justificationsColumns = yesNoDetailColumns(
  justificationsSection,
  justificationsQuestions,
);

const otherCommentsAnswers = yesNoDetailColumns(otherCommentsSection, otherCommentsQuestions);

export const otherCommentsColumns: OwnFieldColumns<OtherCommentsField, OtherComments> = {
  ...otherCommentsAnswers,
  // The sponsors and stakeholders are optional, and none given is stored as none.
  toAttributes: (answers) => ({
    ...otherCommentsAnswers.toAttributes(answers),
    sponsorsAndStakeholders: answers.sponsorsAndStakeholders || null,
  }),
};

export const updateSummaryColumns: OwnFieldColumns<UpdateSummaryField, UpdateSummary> = {
  fromDraft: ({ updateSummary, updateSummaryForReviewers }) => ({
    updateSummary,
    updateSummaryForReviewers,
  }),
  // The information for the reviewers is optional, and none given is stored as none.
  toAttributes: (answers) => ({
    ...answers,
    updateSummaryForReviewers: answers.updateSummaryForReviewers || null,
  }),
};

export const sexGenderAndEthnicityColumns: IndicatorSectionColumns<
  SexGenderAndEthnicityField,
  SexGenderAndEthnicity,
  SexGenderAndEthnicityAnswers
> = {
  fromDraft: (draft) => ({
    demographics: draft.demographics ?? [],
    sexes: draft.sexes ?? [],
    genders: draft.genders ?? [],
    ethnicGroups: draft.ethnicGroups ?? [],
  }),
  // The lists of a demographic not collected are cleared, whatever the form sent.
  toAttributes: ({ demographics, sexes, genders, ethnicGroups }) => ({
    demographics,
    sexes: demographics.includes('sex') ? sexes : null,
    genders: demographics.includes('gender') ? genders : null,
    ethnicGroups: demographics.includes('ethnicity') ? ethnicGroups : null,
  }),
};

/** The publishing date with the instant it names. */
export type PublishingDateWithInstant = PublishingDate & { scheduledPublishAt: Date };

/** The date and time a publisher typed, from the instant they name in UK time. */
function publishingDateTimeAnswers(
  scheduledPublishAt: Date | null,
): Record<PublishingDateTimeField, string | null> {
  if (scheduledPublishAt === null) {
    return {
      publishingDateDay: null,
      publishingDateMonth: null,
      publishingDateYear: null,
      publishingTimeHour: null,
      publishingTimeMinute: null,
    };
  }

  return publishingDateValues(scheduledPublishAt);
}

// A draft is fast-tracked when it holds a reason. A reason typed and then unticked is dropped,
// whatever the form sent.
export const publishingDateColumns: IndicatorSectionColumns<
  PublishingDateField,
  PublishingDateWithInstant
> = {
  fromDraft: ({ scheduledPublishAt, fastTrackReason }) => ({
    ...publishingDateTimeAnswers(scheduledPublishAt),
    fastTracked: fastTrackReason === null ? null : 'yes',
    fastTrackReason,
  }),
  toAttributes: ({ scheduledPublishAt, fastTracked, fastTrackReason }) => ({
    scheduledPublishAt,
    fastTrackReason: fastTracked === 'yes' ? fastTrackReason : null,
  }),
};

// An unticked box is stored as not done, so the form shows it unticked rather than unanswered.
export const qaConfirmationColumns: OwnFieldColumns<QaConfirmationField, QaConfirmation> = {
  fromDraft: ({ qaConfirmed }) => ({ qaConfirmed: qaConfirmed ? 'yes' : null }),
  toAttributes: ({ qaConfirmed }) => ({ qaConfirmed: qaConfirmed === 'yes' }),
};
