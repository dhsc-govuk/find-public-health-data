import {
  agesAnswersSchema,
  agesSection,
  benchmarkingAnswersSchema,
  benchmarkingSection,
  type CiMethod,
  calculationSection,
  confidenceIntervalsSection,
  type DataProvider,
  definitionAndRationaleSection,
  formatAndSourcesAnswersSchema,
  formatAndSourcesSection,
  type IndicatorSection,
  type IndicatorTaskKey,
  indicatorSectionAnswersSchema,
  indicatorSectionErrorSchema,
  justificationsSection,
  otherCommentsSection,
  otherNotesAndCaveatsSection,
  periodTypeAnswersSchema,
  periodTypeSection,
  polaritySection,
  publishingDateSection,
  researchLinksAnswersSchema,
  researchLinksSection,
  sexGenderAndEthnicityAnswersSchema,
  sexGenderAndEthnicitySection,
  subtopicsOf,
  type TagOptions,
  taggingAnswersSchema,
  taggingSection,
  updateFrequencySection,
  updateSummarySection,
  type ValueTypeAndUnitOptions,
  valueTypeAndUnitsSection,
  varianceAndQualitySection,
} from '@fphd/internal-api-features/contract';
import type { ApiResponseSchema } from '@fphd/web-server/api-client';

/** A one-row table for England, which the check page accepts. */
export const SAMPLE_DATA_TABLE = [
  'area_code,period_start,period_end,value',
  'E92000001,2019-04-01,2020-03-31,83.8',
].join('\n');

/** The choices the sample answers pick from, as the API offers them to the section pages. */
export interface SampleAnswerOptions {
  valueTypesAndUnits: ValueTypeAndUnitOptions;
  ciMethods: readonly CiMethod[];
  dataProviders: readonly DataProvider[];
  tags: TagOptions;
}

/** One section's sample answers, and the schemas its page saves them with. */
export interface SampleAnswer {
  key: IndicatorTaskKey;
  answers: unknown;
  /** The section's own schema, which the answers pass before they are sent. */
  schema: ApiResponseSchema<unknown>;
  /** The section's answers as the API returns them. */
  answersSchema: ApiResponseSchema<unknown>;
  errorSchema: ApiResponseSchema<{ error: string }>;
}

function sample<Field extends string, Values, Input, ErrorField extends string, Answers>(
  section: IndicatorSection<Field, Values, Input, ErrorField, Answers>,
  answers: NoInfer<Input>,
  answersSchema: ApiResponseSchema<unknown> = indicatorSectionAnswersSchema(section.fields),
): SampleAnswer {
  return {
    key: section.key,
    answers,
    schema: section.schema,
    answersSchema,
    errorSchema: indicatorSectionErrorSchema(section),
  };
}

/** A text section's answers, every field the sample leaves out answered blank. */
function text<Field extends string, Values, ErrorField extends string, Answers>(
  section: IndicatorSection<Field, Values, Record<Field, string>, ErrorField, Answers>,
  answers: Partial<Record<NoInfer<Field>, string>>,
): SampleAnswer {
  const blank = Object.fromEntries(section.fields.options.map((field) => [field, '']));

  return sample(section, { ...blank, ...answers } as Record<Field, string>);
}

function named<Option extends { name: string }>(
  options: readonly Option[],
  name: string,
  what: string,
): Option {
  const option = options.find((candidate) => candidate.name === name);

  if (option === undefined) throw new Error(`The API offers no ${what} named ${name}`);
  return option;
}

function first<Option>(options: readonly Option[], what: string): Option {
  const [option] = options;

  if (option === undefined) throw new Error(`The API offers no ${what}`);
  return option;
}

/**
 * Answers to every section but the name and the data table, as a publisher could give them, in
 * task list order. The publishing date is 1 April of the year after `now`'s.
 */
export function sampleAnswers(options: SampleAnswerOptions, now: Date): SampleAnswer[] {
  const { valueTypesAndUnits, ciMethods, dataProviders, tags } = options;
  const sources = [{ providerId: first(dataProviders, 'data provider').id, sourceId: null }];
  const topicId = first(tags.topics, 'topic').id;
  // A topic with subtopics is tagged with one of them.
  const subtopicIds = subtopicsOf(tags, topicId)
    .slice(0, 1)
    .map(({ id }) => id);

  return [
    text(valueTypeAndUnitsSection, {
      valueTypeId: named(valueTypesAndUnits.valueTypes, 'Count', 'value type').id,
      countMeasure: 'people',
    }),
    sample(
      sexGenderAndEthnicitySection,
      {
        demographics: ['sex'],
        sexes: ['persons'],
        genders: [],
        ethnicGroups: [],
      },
      sexGenderAndEthnicityAnswersSchema,
    ),
    sample(
      agesSection,
      { ageType: 'all', ageRanges: [], specificAge: '', specificAgeUnit: '', ageDetail: '' },
      agesAnswersSchema,
    ),
    sample(
      periodTypeSection,
      {
        timePeriods: ['single-years'],
        multipleYearsCount: '',
        multipleYearsYearType: '',
        multipleYearsEndDay: '',
        multipleYearsEndMonth: '',
        yearType: 'financial',
        yearEndDay: '',
        yearEndMonth: '',
        dateRangeStartDay: '',
        dateRangeStartMonth: '',
        dateRangeEndDay: '',
        dateRangeEndMonth: '',
        periodsRolling: 'no',
        rollingFrequency: '',
        valuesCumulative: 'no',
        publishedFrom: '',
      },
      periodTypeAnswersSchema,
    ),
    text(polaritySection, { polarity: 'lower-is-better' }),
    text(definitionAndRationaleSection, {
      definition: 'A sample definition.',
      rationale: 'A sample rationale.',
    }),
    sample(
      formatAndSourcesSection,
      {
        hasNumeratorDenominator: 'yes',
        numeratorSources: sources,
        numeratorDefinition: 'Sample numerator.',
        numeratorDisclosureControl: 'not-applicable',
        numeratorDisclosureControlDetail: '',
        denominatorSources: sources,
        denominatorDefinition: 'Sample denominator.',
        denominatorDisclosureControl: 'not-applicable',
        denominatorDisclosureControlDetail: '',
        dataValues: [],
      },
      formatAndSourcesAnswersSchema,
    ),
    // No with a methodology, which a value type with no standard method, such as Score, accepts too.
    text(calculationSection, {
      standardMethodUsed: 'no',
      methodology: 'A sample method.',
      calculatedBy: 'ohid',
    }),
    text(confidenceIntervalsSection, {
      ciMethodId: named(ciMethods, "Byar's method", 'confidence interval method').id,
      hasCiMethodModifications: 'no',
    }),
    sample(benchmarkingSection, { hasGoalBenchmark: 'no', goals: [] }, benchmarkingAnswersSchema),
    text(otherNotesAndCaveatsSection, {
      hasDataQualityIssues: 'no',
      hasCaveats: 'no',
      hasOtherNotes: 'no',
    }),
    sample(
      taggingSection,
      {
        topicIds: [topicId],
        subtopicIds,
        indicatorTypeIds: [first(tags.indicatorTypes, 'indicator type').id],
        hasFramework: 'no',
        frameworkIds: [],
        phofIndicatorNumber: '',
        hasLifeStage: 'no',
        lifeStageIds: [],
        hasRiskFactor: 'no',
        riskFactorIds: [],
        hasOfficialStatistics: 'no',
        officialStatisticsDesignation: '',
      },
      taggingAnswersSchema,
    ),
    sample(
      researchLinksSection,
      {
        hasResearchLink: 'yes',
        researchLinkUrl: 'https://www.gov.uk/search/research-and-statistics',
        researchLinkText: 'Sample research and statistics release',
        earlierResearchLinks: [],
      },
      researchLinksAnswersSchema,
    ),
    text(updateFrequencySection, { updateFrequency: 'annually' }),
    text(publishingDateSection, {
      publishingDateDay: '1',
      publishingDateMonth: '4',
      publishingDateYear: String(now.getFullYear() + 1),
      publishingTimeHour: '09',
      publishingTimeMinute: '30',
    }),
    text(varianceAndQualitySection, {
      variation: 'Little.',
      qualityAssurance: 'Checked.',
    }),
    text(justificationsSection, {
      ciMethodJustification: 'Standard.',
      dataSourcesJustification: 'The best available.',
      inequalitiesIncluded: 'Deprivation.',
      hasExclusions: 'no',
      hasAutomation: 'no',
      noAutomationReason: 'Not supported for this data source.',
    }),
    text(otherCommentsSection, { hasReviewerComments: 'no' }),
    text(updateSummarySection, { updateSummary: 'Sample update.' }),
  ];
}
