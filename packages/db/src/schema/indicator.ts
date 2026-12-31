import { AGE_TYPES, AGE_UNIT_DAYS, AGE_UNITS, type AgeType, MAX_AGE } from '@fphd/utils/ages';
import { INDICATOR_CALCULATED_BY, type IndicatorCalculatedBy } from '@fphd/utils/calculated-by';
import { CI_CONFIDENCE_LEVELS } from '@fphd/utils/ci-confidence-level';
import {
  GAP_OBJECTS,
  type GapObject,
  MEASURES,
  type Measure,
  RATE_OBJECTS,
  RATE_PERS,
  RATIO_FORMATS,
  type RateObject,
  type RatePer,
} from '@fphd/utils/counts-and-values';
import {
  INDICATOR_DISCLOSURE_CONTROL,
  type IndicatorDisclosureControl,
} from '@fphd/utils/disclosure-control';
import {
  INDICATOR_VERSION_STATUSES,
  type IndicatorVersionStatus,
} from '@fphd/utils/indicator-version-status';
import { OFFICIAL_STATISTICS_DESIGNATIONS } from '@fphd/utils/official-statistics';
import {
  ROLLING_FREQUENCIES,
  TIME_PERIODS,
  type TimePeriod,
  YEAR_TYPES,
  type YearType,
} from '@fphd/utils/period-type';
import { GOAL_POLARITIES, POLARITIES } from '@fphd/utils/polarity';
import { GOAL_LOWER_COMPARISONS, GOAL_UPPER_COMPARISONS } from '@fphd/utils/policy-goal';
import {
  DEMOGRAPHICS,
  type Demographic,
  ETHNIC_GROUPS,
  GENDERS,
  SEXES,
} from '@fphd/utils/sex-gender-and-ethnicity';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@fphd/utils/slug';
import { INDICATOR_SOURCE_PARTS, type IndicatorSourcePart } from '@fphd/utils/source-part';
import {
  UPDATE_FREQUENCIES,
  UPDATE_FREQUENCIES_WITH_REASON,
  UPDATE_FREQUENCY_MAX_YEARS,
  UPDATE_FREQUENCY_MIN_YEARS,
  type UpdateFrequency,
} from '@fphd/utils/update-frequency';
import {
  type FingertipsFormatting,
  INDIRECTLY_STANDARDISED_VALUE_TYPE_IDS,
  STANDARD_POPULATIONS,
  type StandardPopulation,
  VALUE_TYPE_IDS,
} from '@fphd/utils/value-type-and-unit';
import { type AnyColumn, asc, desc, eq, type SQL, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  pgView,
  primaryKey,
  QueryBuilder,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { literals, uuidPrimaryKey } from './helpers.ts';
import {
  ciMethod,
  comparatorMethod,
  dataProvider,
  dataProviderSource,
  dataSource,
  valueType,
} from './lookup.ts';
import { team } from './team.ts';
import { uploadBatch } from './upload.ts';
import { audit } from './user.ts';

/**
 * The statuses of the version a publisher works on, until it is published: an indicator has at
 * most one. A scheduled version is a draft an admin has confirmed the publication date of.
 */
export const UNPUBLISHED_VERSION_STATUSES = [
  'draft',
  'scheduled',
] as const satisfies readonly IndicatorVersionStatus[];

/**
 * The unpublished statuses as SQL literals, for raw SQL: postgres.js nests them with `unsafe`,
 * so a statement's predicate matches the one-unpublished index's under any plan.
 */
export const UNPUBLISHED_STATUS_LITERALS = UNPUBLISHED_VERSION_STATUSES.map(
  (status) => `'${status}'`,
).join(', ');

/**
 * Whether `status` names an unpublished version. The statuses are literals, as the one-unpublished
 * index's predicate has them, so the planner can use it.
 */
export function isUnpublished(status: AnyColumn): SQL {
  return sql`${status} IN (${literals(UNPUBLISHED_VERSION_STATUSES)})`;
}

/**
 * SQL that is true when `status` is 'scheduled'. It writes 'scheduled' as a literal rather than
 * as a query parameter, so the planner can use the partial index of scheduled versions,
 * `idx_indicator_version_scheduled_publish_at`, whose condition is built by this function too.
 */
export function isScheduled(status: AnyColumn): SQL {
  return sql`${status} = ${literals(['scheduled'])}`;
}

/** A yes whose detail the contract requires: the detail is kept beside a yes and nothing else. */
function detailBesideYes(answer: AnyPgColumn, detail: AnyPgColumn): SQL {
  return sql`(${answer} IS TRUE) = (${detail} IS NOT NULL)`;
}

/** A no whose detail the contract requires: the detail is kept beside a no and nothing else. */
function detailBesideNo(answer: AnyPgColumn, detail: AnyPgColumn): SQL {
  return sql`(${answer} IS FALSE) = (${detail} IS NOT NULL)`;
}

/** A choice whose detail the contract requires, kept beside that choice and nothing else. */
function detailBesideChoice(column: AnyPgColumn, choice: string, detail: AnyPgColumn): SQL {
  return sql`(${column} IS NOT DISTINCT FROM ${literals([choice])}) = (${detail} IS NOT NULL)`;
}

/** A list of choices from a closed set, which holds at least one when it is answered. */
function someOf(list: AnyPgColumn, values: readonly string[]): SQL {
  return sql`${list} <@ ARRAY[${literals(values)}]::text[] AND cardinality(${list}) > 0`;
}

/**
 * The list a demographic asks for, such as the sexes included, which the contract requires when
 * that demographic was collected. It is kept beside that demographic being collected and nothing
 * else.
 */
function listBesideDemographic(
  demographics: AnyPgColumn,
  demographic: Demographic,
  list: AnyPgColumn,
): SQL {
  return sql`((${demographics} @> ARRAY[${literals([demographic])}]::text[]) IS TRUE) = (${list} IS NOT NULL)`;
}

/**
 * An answer a kind of time period asks for, such as the number of years, which the contract
 * requires when that kind is ticked. It is kept beside that kind being ticked and nothing else.
 */
function besideTimePeriod(timePeriods: AnyPgColumn, period: TimePeriod, answer: AnyPgColumn): SQL {
  return sql`((${timePeriods} @> ARRAY[${literals([period])}]::text[]) IS TRUE) = (${answer} IS NOT NULL)`;
}

/**
 * A year type's end date, kept beside a year ending on a specified date and nothing else, with
 * both its day and its month.
 */
function yearEndBesideYearType(yearType: AnyPgColumn, day: AnyPgColumn, month: AnyPgColumn): SQL {
  return sql`(${day} IS NOT NULL) = (${yearType} IS NOT DISTINCT FROM ${literals(['specified-end-date' satisfies YearType])}) AND (${month} IS NOT NULL) = (${day} IS NOT NULL)`;
}

/** A day of that month in some year, so 29 February is one. */
function dayOfMonth(day: AnyPgColumn, month: AnyPgColumn): SQL {
  return sql`${month} BETWEEN 1 AND 12 AND ${day} BETWEEN 1 AND CASE WHEN ${month} = 2 THEN 29 WHEN ${month} IN (4, 6, 9, 11) THEN 30 ELSE 31 END`;
}

/** An age in days, as the contract compares ages; null when either part is. */
function ageInDays(age: AnyPgColumn, unit: AnyPgColumn): SQL {
  const days = Object.entries(AGE_UNIT_DAYS).map(
    ([name, length]) => `WHEN '${name}' THEN ${length}`,
  );
  return sql`${age} * CASE ${unit} ${sql.raw(days.join(' '))} END`;
}

// Starts above every Fingertips number carried over in the seed, so this service's own
// numbering is visible at a glance.
export const indicatorShortIdSeq = pgSequence('indicator_short_id_seq', { startWith: 100000 });

/** The indicator's identity: nothing here is editable, so nothing here is versioned. */
export const indicator = pgTable('indicator', {
  id: uuidPrimaryKey(),
  // The public indicator number, carried over from Fingertips where there was one and
  // minted here otherwise; it appears in published URLs, so it never changes.
  shortId: integer()
    .notNull()
    .unique('indicator_short_id_unique')
    .default(sql`nextval('indicator_short_id_seq')`),
  // When the source system last published data for this indicator. It describes the data,
  // not the editorial content, so it stays off the version.
  dataUpdatedAt: timestamp({ withTimezone: true }),
  // The team whose publishers own it.
  teamId: uuid()
    .notNull()
    .references(() => team.id),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * Everything a publisher edits, one row per draft or publication. Attribute columns are
 * nullable so a draft can be incomplete; completeness is checked when a draft is
 * submitted, not by the table.
 */
export const indicatorVersion = pgTable(
  'indicator_version',
  {
    id: uuidPrimaryKey(),
    indicatorId: uuid()
      .notNull()
      .references(() => indicator.id),
    status: text({ enum: INDICATOR_VERSION_STATUSES }).notNull().default('draft'),
    // Set by a workflow step whose submission status stops the publisher editing the draft,
    // and cleared by one that frees it; nothing else writes it.
    isLocked: boolean().notNull().default(false),
    publishedAt: timestamp({ withTimezone: true }),
    // When the publisher asks for this version to be published; published_at records when it was.
    scheduledPublishAt: timestamp({ withTimezone: true }),
    // Why the publisher asks for a date inside the notice period. Only a fast-tracked draft has
    // one, so a null reason means the draft is not fast-tracked.
    fastTrackReason: text(),
    // The batch holding this version's data, which later versions share until a new upload.
    uploadBatchId: uuid(),
    // When the publisher confirmed the data table; an upload clears it.
    dataTableConfirmedAt: timestamp({ withTimezone: true }),
    // A draft is only ever created from the page that asks for a name.
    name: text().notNull(),
    // Derived from the name by slugify, and the indicator's public address. An exclusion
    // constraint, which drizzle cannot express, keeps a slug to one indicator for ever.
    slug: text().notNull(),
    // Value types, counts and units
    valueTypeId: uuid().references(() => valueType.id),
    // Asked of a directly standardised rate only, and the detail of an other population or of
    // the population an indirectly standardised value type is standardised against.
    standardPopulation: text({ enum: STANDARD_POPULATIONS }),
    standardPopulationDetail: text(),
    // What the counts and values are. Which of these a value type asks is in
    // @fphd/utils/counts-and-values, and each detail is the publisher's words under "Other".
    hasCount: boolean(),
    countMeasure: text({ enum: MEASURES }),
    countMeasureDetail: text(),
    countIsEstimate: boolean(),
    ratePer: integer().$type<RatePer>(),
    rateObject: text({ enum: RATE_OBJECTS }),
    rateObjectDetail: text(),
    valueSameAsCount: boolean(),
    valueMeasure: text({ enum: MEASURES }),
    valueMeasureDetail: text(),
    gapObject: text({ enum: GAP_OBJECTS }),
    gapObjectDetail: text(),
    ratioFormat: text({ enum: RATIO_FORMATS }),
    // Sex, gender and ethnicity: what was collected, and the ones included of each.
    demographics: text({ enum: DEMOGRAPHICS }).array(),
    sexes: text({ enum: SEXES }).array(),
    genders: text({ enum: GENDERS }).array(),
    ethnicGroups: text({ enum: ETHNIC_GROUPS }).array(),
    // Ages
    // The ranges an age type of range gives are rows of indicator_version_age_range.
    ageType: text({ enum: AGE_TYPES }),
    specificAge: smallint(),
    specificAgeUnit: text({ enum: AGE_UNITS }),
    ageDetail: text(),
    // Time periods: the kinds of period ticked, each kind keeping the answers it asks for.
    timePeriods: text({ enum: TIME_PERIODS }).array(),
    // Periods of more than 1 year ask how many years and which year they belong to.
    multipleYearsCount: smallint(),
    multipleYearsYearType: text({ enum: YEAR_TYPES }),
    multipleYearsEndDay: smallint(),
    multipleYearsEndMonth: smallint(),
    // Single years ask which year they belong to. Each year type asks for the end date only of a
    // year ending on a specified one.
    yearType: text({ enum: YEAR_TYPES }),
    yearEndDay: smallint(),
    yearEndMonth: smallint(),
    // A specific date range is a window of the year, from one day and month to another, which
    // recurs every year and may cross the new year.
    dateRangeStartDay: smallint(),
    dateRangeStartMonth: smallint(),
    dateRangeEndDay: smallint(),
    dateRangeEndMonth: smallint(),
    periodsRolling: boolean(),
    rollingFrequency: text({ enum: ROLLING_FREQUENCIES }),
    valuesCumulative: boolean(),
    publishedFrom: date(),
    // Polarity
    polarity: text({ enum: POLARITIES }),
    // Definition and rationale
    definition: text(),
    rationale: text(),
    // Indicator format and sources: a numerator and denominator, or the data values held in
    // indicator_version_data_value. The sources of each are rows of indicator_version_source.
    hasNumeratorDenominator: boolean(),
    numeratorDefinition: text(),
    numeratorDisclosureControl: text({ enum: INDICATOR_DISCLOSURE_CONTROL }),
    numeratorDisclosureControlDetail: text(),
    denominatorDefinition: text(),
    denominatorDisclosureControl: text({ enum: INDICATOR_DISCLOSURE_CONTROL }),
    denominatorDisclosureControlDetail: text(),
    dataSourceId: uuid().references(() => dataSource.id),
    // How the indicator was calculated
    // Not asked of a value type with no standard method, such as Score, nor before a value type
    // is chosen. The methodology is asked under a no, and alone where the question is not asked.
    standardMethodUsed: boolean(),
    methodology: text(),
    calculatedBy: text({ enum: INDICATOR_CALCULATED_BY }),
    calculatedByDetail: text(),
    // Confidence intervals
    ciMethodId: uuid().references(() => ciMethod.id),
    // Asked of a standard CI method only, and the modifications only when there were some.
    hasCiMethodModifications: boolean(),
    ciMethodModificationsDetail: text(),
    // Asked of an other CI method only.
    ciMethodDetail: text(),
    ciConfidenceLevel: text({ enum: CI_CONFIDENCE_LEVELS }),
    // Retain source-wide formatting settings so area and period selections cannot change the CI cap.
    fingertipsFormatting: jsonb().$type<FingertipsFormatting>(),
    // Benchmarking
    comparatorMethodId: uuid().references(() => comparatorMethod.id),
    // The goals a yes gives are rows of indicator_version_goal.
    hasGoalBenchmark: boolean(),
    // Quality, caveats and interpretation
    // Each answer's detail is asked for, and required, only when the answer is yes. Data quality
    // issues are explained in the caveats, so a yes to them needs a yes to caveats.
    hasDataQualityIssues: boolean(),
    hasCaveats: boolean(),
    caveatsDetail: text(),
    hasOtherNotes: boolean(),
    otherNotesDetail: text(),
    // Tagging
    // The answered state of lists held in child tables, which a check cannot compare with the
    // rows, so the API keeps them in step: null until asked, false for an answered no.
    hasRiskFactor: boolean(),
    hasFramework: boolean(),
    // Asked only beside the Public Health Outcomes Framework, and never published.
    phofIndicatorNumber: text(),
    hasLifeStage: boolean(),
    // The designation is kept beside a yes alone.
    hasOfficialStatistics: boolean(),
    officialStatisticsDesignation: text({ enum: OFFICIAL_STATISTICS_DESIGNATIONS }),
    // GOV.UK research and statistics links
    // Whether this version adds a link, which is a row of indicator_version_research_link: null
    // until asked, so a draft opened from a published version starts unanswered.
    hasResearchLink: boolean(),
    // Update frequency
    updateFrequency: text({ enum: UPDATE_FREQUENCIES }),
    updateFrequencyReason: text(),
    updateFrequencyText: text(),
    updateFrequencyYears: smallint(),
    // Notes for reviewers, never published.
    // Variance and quality
    variation: text(),
    qualityAssurance: text(),
    sourceDataIssuesDetail: text(),
    // Justifications
    ciMethodJustification: text(),
    dataSourcesJustification: text(),
    inequalitiesIncluded: text(),
    hasExclusions: boolean(),
    exclusionsDetail: text(),
    hasAutomation: boolean(),
    automationDetail: text(),
    noAutomationReason: text(),
    // Other comments
    sponsorsAndStakeholders: text(),
    hasReviewerComments: boolean(),
    reviewerCommentsDetail: text(),
    // Update summary
    // What an update to a live indicator changed: a summary for the public history, and more
    // for the reviewers. Each update writes its own, so a draft opened from a published version
    // starts without them.
    updateSummary: text(),
    updateSummaryForReviewers: text(),
    // Team QA check
    // Whether a team member other than the one who created this version has ticked that they
    // did a QA check of it. Each version is checked afresh, so a draft opened from a published
    // version starts unticked.
    qaConfirmed: boolean().notNull().default(false),
    // The writer of a version is always known: a publisher, or the system user of an import.
    ...audit,
  },
  (t) => [
    check(
      'indicator_version_ci_confidence_level_check',
      sql`${t.ciConfidenceLevel} IN (${literals(CI_CONFIDENCE_LEVELS)})`,
    ),
    check(
      'indicator_version_official_statistics_designation_check',
      sql`${t.officialStatisticsDesignation} IN (${literals(OFFICIAL_STATISTICS_DESIGNATIONS)})`,
    ),
    check(
      'indicator_version_official_statistics_check',
      detailBesideYes(t.hasOfficialStatistics, t.officialStatisticsDesignation),
    ),
    check(
      'indicator_version_status_check',
      sql`${t.status} IN (${literals(INDICATOR_VERSION_STATUSES)})`,
    ),
    check('indicator_version_polarity_check', sql`${t.polarity} IN (${literals(POLARITIES)})`),
    check(
      'indicator_version_update_frequency_check',
      sql`${t.updateFrequency} IN (${literals(UPDATE_FREQUENCIES)})`,
    ),
    // The contract requires a reason beside "No fixed frequency" and "This indicator will no
    // longer be updated", but this check only refuses one beside any other answer. Indicators
    // imported from Fingertips are published with those answers and no reason, and a published
    // version must keep its frequency.
    check(
      'indicator_version_update_frequency_reason_check',
      sql`${t.updateFrequencyReason} IS NULL OR (${t.updateFrequency} IN (${literals(UPDATE_FREQUENCIES_WITH_REASON)})) IS TRUE`,
    ),
    check(
      'indicator_version_update_frequency_years_check',
      sql`${detailBesideChoice(t.updateFrequency, 'every-n-years' satisfies UpdateFrequency, t.updateFrequencyYears)} AND ${t.updateFrequencyYears} BETWEEN ${sql.raw(String(UPDATE_FREQUENCY_MIN_YEARS))} AND ${sql.raw(String(UPDATE_FREQUENCY_MAX_YEARS))}`,
    ),
    check(
      'indicator_version_update_frequency_text_check',
      detailBesideChoice(
        t.updateFrequency,
        'other' satisfies UpdateFrequency,
        t.updateFrequencyText,
      ),
    ),
    check(
      'indicator_version_standard_population_check',
      sql`${t.standardPopulation} IN (${literals(STANDARD_POPULATIONS)})`,
    ),
    check(
      'indicator_version_standard_population_value_type_check',
      sql`${t.standardPopulation} IS NULL OR ${t.valueTypeId} = ${literals([VALUE_TYPE_IDS.directlyStandardisedRate])}`,
    ),
    // Beside an other standard population, or an indirectly standardised value type, alone.
    check(
      'indicator_version_standard_population_detail_check',
      sql`${t.standardPopulationDetail} IS NULL OR ${t.standardPopulation} IS NOT DISTINCT FROM ${literals(['other' satisfies StandardPopulation])} OR ${t.valueTypeId} IN (${literals(INDIRECTLY_STANDARDISED_VALUE_TYPE_IDS)})`,
    ),
    check(
      'indicator_version_standard_population_other_check',
      sql`${t.standardPopulation} IS DISTINCT FROM ${literals(['other' satisfies StandardPopulation])} OR ${t.standardPopulationDetail} IS NOT NULL`,
    ),
    check(
      'indicator_version_count_measure_check',
      sql`${t.countMeasure} IN (${literals(MEASURES)})`,
    ),
    check(
      'indicator_version_count_measure_detail_check',
      detailBesideChoice(t.countMeasure, 'other' satisfies Measure, t.countMeasureDetail),
    ),
    check(
      'indicator_version_rate_per_check',
      sql`${t.ratePer} IN (${sql.raw(RATE_PERS.join(', '))})`,
    ),
    check(
      'indicator_version_rate_object_check',
      sql`${t.rateObject} IN (${literals(RATE_OBJECTS)})`,
    ),
    check(
      'indicator_version_rate_object_detail_check',
      detailBesideChoice(t.rateObject, 'other' satisfies RateObject, t.rateObjectDetail),
    ),
    check(
      'indicator_version_value_measure_check',
      sql`${t.valueMeasure} IN (${literals(MEASURES)})`,
    ),
    check(
      'indicator_version_value_measure_detail_check',
      detailBesideChoice(t.valueMeasure, 'other' satisfies Measure, t.valueMeasureDetail),
    ),
    check('indicator_version_gap_object_check', sql`${t.gapObject} IN (${literals(GAP_OBJECTS)})`),
    check(
      'indicator_version_gap_object_detail_check',
      detailBesideChoice(t.gapObject, 'other' satisfies GapObject, t.gapObjectDetail),
    ),
    check(
      'indicator_version_ratio_format_check',
      sql`${t.ratioFormat} IN (${literals(RATIO_FORMATS)})`,
    ),
    check(
      'indicator_version_ci_method_modifications_detail_check',
      detailBesideYes(t.hasCiMethodModifications, t.ciMethodModificationsDetail),
    ),
    check(
      'indicator_version_methodology_check',
      sql`${t.standardMethodUsed} IS NULL OR (${t.standardMethodUsed} IS FALSE) = (${t.methodology} IS NOT NULL)`,
    ),
    check(
      'indicator_version_calculated_by_check',
      sql`${t.calculatedBy} IN (${literals(INDICATOR_CALCULATED_BY)})`,
    ),
    check(
      'indicator_version_calculated_by_detail_check',
      detailBesideChoice(
        t.calculatedBy,
        'other' satisfies IndicatorCalculatedBy,
        t.calculatedByDetail,
      ),
    ),
    check(
      'indicator_version_numerator_disclosure_control_check',
      sql`${t.numeratorDisclosureControl} IN (${literals(INDICATOR_DISCLOSURE_CONTROL)})`,
    ),
    check(
      'indicator_version_numerator_disclosure_control_detail_check',
      detailBesideChoice(
        t.numeratorDisclosureControl,
        'yes' satisfies IndicatorDisclosureControl,
        t.numeratorDisclosureControlDetail,
      ),
    ),
    check(
      'indicator_version_denominator_disclosure_control_check',
      sql`${t.denominatorDisclosureControl} IN (${literals(INDICATOR_DISCLOSURE_CONTROL)})`,
    ),
    check(
      'indicator_version_denominator_disclosure_control_detail_check',
      detailBesideChoice(
        t.denominatorDisclosureControl,
        'yes' satisfies IndicatorDisclosureControl,
        t.denominatorDisclosureControlDetail,
      ),
    ),
    // An indicator without a numerator and denominator has data values instead, and no answer
    // about either part.
    check(
      'indicator_version_numerator_denominator_check',
      sql`${t.hasNumeratorDenominator} IS NOT FALSE OR (${t.numeratorDefinition} IS NULL AND ${t.numeratorDisclosureControl} IS NULL AND ${t.denominatorDefinition} IS NULL AND ${t.denominatorDisclosureControl} IS NULL)`,
    ),
    check(
      'indicator_version_data_quality_caveats_check',
      sql`${t.hasDataQualityIssues} IS NOT TRUE OR ${t.hasCaveats} IS NOT FALSE`,
    ),
    check('indicator_version_caveats_detail_check', detailBesideYes(t.hasCaveats, t.caveatsDetail)),
    check(
      'indicator_version_other_notes_detail_check',
      detailBesideYes(t.hasOtherNotes, t.otherNotesDetail),
    ),
    check(
      'indicator_version_exclusions_detail_check',
      detailBesideYes(t.hasExclusions, t.exclusionsDetail),
    ),
    check(
      'indicator_version_automation_detail_check',
      detailBesideYes(t.hasAutomation, t.automationDetail),
    ),
    check(
      'indicator_version_no_automation_reason_check',
      detailBesideNo(t.hasAutomation, t.noAutomationReason),
    ),
    check(
      'indicator_version_reviewer_comments_detail_check',
      detailBesideYes(t.hasReviewerComments, t.reviewerCommentsDetail),
    ),
    check('indicator_version_demographics_check', someOf(t.demographics, DEMOGRAPHICS)),
    check('indicator_version_sexes_check', someOf(t.sexes, SEXES)),
    check(
      'indicator_version_sexes_demographic_check',
      listBesideDemographic(t.demographics, 'sex', t.sexes),
    ),
    check('indicator_version_genders_check', someOf(t.genders, GENDERS)),
    check(
      'indicator_version_genders_demographic_check',
      listBesideDemographic(t.demographics, 'gender', t.genders),
    ),
    check('indicator_version_ethnic_groups_check', someOf(t.ethnicGroups, ETHNIC_GROUPS)),
    check(
      'indicator_version_ethnic_groups_demographic_check',
      listBesideDemographic(t.demographics, 'ethnicity', t.ethnicGroups),
    ),
    check('indicator_version_age_type_check', sql`${t.ageType} IN (${literals(AGE_TYPES)})`),
    check(
      'indicator_version_specific_age_unit_check',
      sql`${t.specificAgeUnit} IN (${literals(AGE_UNITS)})`,
    ),
    check(
      'indicator_version_specific_age_check',
      sql`${t.specificAge} BETWEEN 0 AND ${sql.raw(String(MAX_AGE))}`,
    ),
    // A specific age has its unit, and is kept beside that age type, which requires it, alone.
    check(
      'indicator_version_specific_age_pair_check',
      sql`(${t.specificAge} IS NULL) = (${t.specificAgeUnit} IS NULL)`,
    ),
    check(
      'indicator_version_specific_age_type_check',
      detailBesideChoice(t.ageType, 'specific' satisfies AgeType, t.specificAge),
    ),
    check(
      'indicator_version_age_detail_check',
      detailBesideChoice(t.ageType, 'other' satisfies AgeType, t.ageDetail),
    ),
    check('indicator_version_time_periods_check', someOf(t.timePeriods, TIME_PERIODS)),
    check(
      'indicator_version_multiple_years_count_check',
      sql`${t.multipleYearsCount} BETWEEN 2 AND 99`,
    ),
    check(
      'indicator_version_multiple_years_count_period_check',
      besideTimePeriod(t.timePeriods, 'multiple-years', t.multipleYearsCount),
    ),
    check(
      'indicator_version_multiple_years_year_type_check',
      sql`${t.multipleYearsYearType} IN (${literals(YEAR_TYPES)})`,
    ),
    check(
      'indicator_version_multiple_years_year_type_period_check',
      besideTimePeriod(t.timePeriods, 'multiple-years', t.multipleYearsYearType),
    ),
    check(
      'indicator_version_multiple_years_end_check',
      yearEndBesideYearType(
        t.multipleYearsYearType,
        t.multipleYearsEndDay,
        t.multipleYearsEndMonth,
      ),
    ),
    check(
      'indicator_version_multiple_years_end_date_check',
      dayOfMonth(t.multipleYearsEndDay, t.multipleYearsEndMonth),
    ),
    check('indicator_version_year_type_check', sql`${t.yearType} IN (${literals(YEAR_TYPES)})`),
    check(
      'indicator_version_year_type_period_check',
      besideTimePeriod(t.timePeriods, 'single-years', t.yearType),
    ),
    check(
      'indicator_version_year_end_check',
      yearEndBesideYearType(t.yearType, t.yearEndDay, t.yearEndMonth),
    ),
    check('indicator_version_year_end_date_check', dayOfMonth(t.yearEndDay, t.yearEndMonth)),
    // A date range has both its days and both its months, beside that kind and nothing else.
    check(
      'indicator_version_date_range_check',
      sql`${besideTimePeriod(t.timePeriods, 'date-range', t.dateRangeStartDay)} AND (${t.dateRangeStartMonth} IS NOT NULL) = (${t.dateRangeStartDay} IS NOT NULL) AND (${t.dateRangeEndDay} IS NOT NULL) = (${t.dateRangeStartDay} IS NOT NULL) AND (${t.dateRangeEndMonth} IS NOT NULL) = (${t.dateRangeStartDay} IS NOT NULL)`,
    ),
    check(
      'indicator_version_date_range_start_date_check',
      dayOfMonth(t.dateRangeStartDay, t.dateRangeStartMonth),
    ),
    check(
      'indicator_version_date_range_end_date_check',
      dayOfMonth(t.dateRangeEndDay, t.dateRangeEndMonth),
    ),
    check(
      'indicator_version_rolling_frequency_check',
      sql`${t.rollingFrequency} IN (${literals(ROLLING_FREQUENCIES)})`,
    ),
    check(
      'indicator_version_rolling_frequency_rolling_check',
      detailBesideYes(t.periodsRolling, t.rollingFrequency),
    ),
    check(
      'indicator_version_data_table_confirmed_check',
      sql`${t.dataTableConfirmedAt} IS NULL OR ${t.uploadBatchId} IS NOT NULL`,
    ),
    // Target for upload_batch's composite (version, indicator) foreign key.
    unique('indicator_version_id_indicator_id_unique').on(t.id, t.indicatorId),
    // Pairing the batch with indicator_id keeps a version on a batch of its own indicator.
    foreignKey({
      name: 'indicator_version_upload_batch_fk',
      columns: [t.uploadBatchId, t.indicatorId],
      foreignColumns: [uploadBatch.id, uploadBatch.indicatorId],
    }),
    // A published version always says when, and nothing else does, so ordering by
    // published_at never meets a null.
    check(
      'indicator_version_published_at_check',
      sql`(${t.status} = ${literals(['published' satisfies IndicatorVersionStatus])}) = (${t.publishedAt} IS NOT NULL)`,
    ),
    // The shape slugify yields and a short id cannot take; reserved words are checked by the app.
    check(
      'indicator_version_slug_check',
      sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN.source}'`)} AND ${t.slug} !~ '^[0-9]+$' AND length(${t.slug}) <= ${sql.raw(String(SLUG_MAX_LENGTH))}`,
    ),
    // One unpublished version per indicator, as a constraint rather than a convention. An
    // indicator may hold several published versions; reads take the most recently published one.
    uniqueIndex('idx_indicator_version_one_unpublished')
      .on(t.indicatorId)
      .where(sql`${t.status} IN (${literals(UNPUBLISHED_VERSION_STATUSES)})`),
    // Scheduled publication finds due versions through this index. It holds only scheduled
    // versions, ordered by publication time and then id, which is the order they are published.
    index('idx_indicator_version_scheduled_publish_at')
      .on(t.scheduledPublishAt, t.id)
      .where(isScheduled(t.status)),
    index('idx_indicator_version_indicator').on(t.indicatorId),
    index('idx_indicator_version_slug').on(t.slug),
    index('idx_indicator_version_name_trgm').using('gin', t.name.op('gin_trgm_ops')),
  ],
);

/** The age ranges a version covers, in the order the publisher gave them. */
export const indicatorVersionAgeRange = pgTable(
  'indicator_version_age_range',
  {
    indicatorVersionId: uuid().notNull(),
    position: smallint().notNull(),
    lowerLimit: smallint(),
    lowerLimitUnit: text({ enum: AGE_UNITS }),
    upperLimit: smallint(),
    upperLimitUnit: text({ enum: AGE_UNITS }),
  },
  (t) => [
    primaryKey({ columns: [t.indicatorVersionId, t.position] }),
    foreignKey({
      name: 'indicator_version_age_range_version_fk',
      columns: [t.indicatorVersionId],
      foreignColumns: [indicatorVersion.id],
    }),
    check('indicator_version_age_range_position_check', sql`${t.position} >= 0`),
    check(
      'indicator_version_age_range_lower_limit_unit_check',
      sql`${t.lowerLimitUnit} IN (${literals(AGE_UNITS)})`,
    ),
    check(
      'indicator_version_age_range_upper_limit_unit_check',
      sql`${t.upperLimitUnit} IN (${literals(AGE_UNITS)})`,
    ),
    check(
      'indicator_version_age_range_limits_check',
      sql`${t.lowerLimit} BETWEEN 0 AND ${sql.raw(String(MAX_AGE))} AND ${t.upperLimit} BETWEEN 0 AND ${sql.raw(String(MAX_AGE))}`,
    ),
    // Each limit has its unit, and a range has at least one limit.
    check(
      'indicator_version_age_range_lower_limit_pair_check',
      sql`(${t.lowerLimit} IS NULL) = (${t.lowerLimitUnit} IS NULL)`,
    ),
    check(
      'indicator_version_age_range_upper_limit_pair_check',
      sql`(${t.upperLimit} IS NULL) = (${t.upperLimitUnit} IS NULL)`,
    ),
    check(
      'indicator_version_age_range_limit_check',
      sql`${t.lowerLimit} IS NOT NULL OR ${t.upperLimit} IS NOT NULL`,
    ),
    check(
      'indicator_version_age_range_order_check',
      sql`${ageInDays(t.upperLimit, t.upperLimitUnit)} >= ${ageInDays(t.lowerLimit, t.lowerLimitUnit)}`,
    ),
  ],
);

/**
 * The policy goals a version gives, in the order the publisher gave them. A goal with a single
 * value has no upper value. How the values and comparisons make bands is in
 * `@fphd/utils/policy-goal`.
 */
export const indicatorVersionGoal = pgTable(
  'indicator_version_goal',
  {
    indicatorVersionId: uuid().notNull(),
    position: smallint().notNull(),
    lowerComparison: text({ enum: GOAL_LOWER_COMPARISONS }).notNull(),
    lowerValue: doublePrecision().notNull(),
    upperComparison: text({ enum: GOAL_UPPER_COMPARISONS }),
    upperValue: doublePrecision(),
    polarity: text({ enum: GOAL_POLARITIES }).notNull(),
    policyDetail: text(),
  },
  (t) => [
    primaryKey({ columns: [t.indicatorVersionId, t.position] }),
    foreignKey({
      name: 'indicator_version_goal_version_fk',
      columns: [t.indicatorVersionId],
      foreignColumns: [indicatorVersion.id],
    }),
    check('indicator_version_goal_position_check', sql`${t.position} >= 0`),
    check(
      'indicator_version_goal_lower_comparison_check',
      sql`${t.lowerComparison} IN (${literals(GOAL_LOWER_COMPARISONS)})`,
    ),
    check(
      'indicator_version_goal_upper_comparison_check',
      sql`${t.upperComparison} IN (${literals(GOAL_UPPER_COMPARISONS)})`,
    ),
    check(
      'indicator_version_goal_polarity_check',
      sql`${t.polarity} IN (${literals(GOAL_POLARITIES)})`,
    ),
    // An upper value has its comparison, and is higher than the lower value.
    check(
      'indicator_version_goal_upper_pair_check',
      sql`(${t.upperValue} IS NULL) = (${t.upperComparison} IS NULL)`,
    ),
    check(
      'indicator_version_goal_upper_value_check',
      sql`${t.upperValue} IS NULL OR ${t.upperValue} > ${t.lowerValue}`,
    ),
    // Postgres orders NaN above Infinity, so these bounds refuse it too.
    check(
      'indicator_version_goal_values_check',
      sql`${t.lowerValue} > '-Infinity' AND ${t.lowerValue} < 'Infinity' AND ${t.upperValue} < 'Infinity'`,
    ),
  ],
);

/**
 * The GOV.UK research and statistics links of a version, latest first. Each names the version that
 * added it, which a draft opened from a published version keeps, so the earlier links can be told
 * from one the draft adds.
 */
export const indicatorVersionResearchLink = pgTable(
  'indicator_version_research_link',
  {
    indicatorVersionId: uuid().notNull(),
    position: smallint().notNull(),
    url: text().notNull(),
    linkText: text().notNull(),
    addedInVersionId: uuid().notNull(),
  },
  (t) => [
    // The generated name would be cut short at 63 bytes.
    primaryKey({
      name: 'indicator_version_research_link_pkey',
      columns: [t.indicatorVersionId, t.position],
    }),
    foreignKey({
      name: 'indicator_version_research_link_version_fk',
      columns: [t.indicatorVersionId],
      foreignColumns: [indicatorVersion.id],
    }),
    foreignKey({
      name: 'indicator_version_research_link_added_in_version_fk',
      columns: [t.addedInVersionId],
      foreignColumns: [indicatorVersion.id],
    }),
    check('indicator_version_research_link_position_check', sql`${t.position} >= 0`),
    // So deleting a version need not read every link to check none names it.
    index('idx_indicator_version_research_link_added_in_version_id').on(t.addedInVersionId),
  ],
);

/**
 * The data values of a version without a numerator and denominator, in the order the publisher
 * gave them. Each one's sources are rows of indicator_version_source.
 */
export const indicatorVersionDataValue = pgTable(
  'indicator_version_data_value',
  {
    indicatorVersionId: uuid().notNull(),
    position: smallint().notNull(),
    definition: text(),
    disclosureControl: text({ enum: INDICATOR_DISCLOSURE_CONTROL }),
    disclosureControlDetail: text(),
  },
  (t) => [
    primaryKey({ columns: [t.indicatorVersionId, t.position] }),
    foreignKey({
      name: 'indicator_version_data_value_version_fk',
      columns: [t.indicatorVersionId],
      foreignColumns: [indicatorVersion.id],
    }),
    check('indicator_version_data_value_position_check', sql`${t.position} >= 0`),
    check(
      'indicator_version_data_value_disclosure_control_check',
      sql`${t.disclosureControl} IN (${literals(INDICATOR_DISCLOSURE_CONTROL)})`,
    ),
    check(
      'indicator_version_data_value_disclosure_control_detail_check',
      detailBesideChoice(
        t.disclosureControl,
        'yes' satisfies IndicatorDisclosureControl,
        t.disclosureControlDetail,
      ),
    ),
  ],
);

/**
 * The providers, and where named their sources, of a version's numerator, denominator and data
 * values, in the order the publisher added them. A null source is the provider with no specific
 * source. A data value's sources name its position, and their own positions run on through the
 * version's data values, so the key needs no data value.
 */
export const indicatorVersionSource = pgTable(
  'indicator_version_source',
  {
    indicatorVersionId: uuid().notNull(),
    part: text({ enum: INDICATOR_SOURCE_PARTS }).notNull(),
    position: smallint().notNull(),
    providerId: uuid().notNull(),
    sourceId: uuid(),
    dataValuePosition: smallint(),
  },
  (t) => [
    primaryKey({ columns: [t.indicatorVersionId, t.part, t.position] }),
    foreignKey({
      name: 'indicator_version_source_version_fk',
      columns: [t.indicatorVersionId],
      foreignColumns: [indicatorVersion.id],
    }),
    foreignKey({
      name: 'indicator_version_source_provider_fk',
      columns: [t.providerId],
      foreignColumns: [dataProvider.id],
    }),
    foreignKey({
      name: 'indicator_version_source_data_value_fk',
      columns: [t.indicatorVersionId, t.dataValuePosition],
      foreignColumns: [
        indicatorVersionDataValue.indicatorVersionId,
        indicatorVersionDataValue.position,
      ],
    }),
    check(
      'indicator_version_source_part_check',
      sql`${t.part} IN (${literals(INDICATOR_SOURCE_PARTS)})`,
    ),
    check('indicator_version_source_position_check', sql`${t.position} >= 0`),
    // A data value's sources name their data value, and no other source names one.
    check(
      'indicator_version_source_data_value_check',
      sql`(${t.part} = ${literals(['data-value' satisfies IndicatorSourcePart])}) = (${t.dataValuePosition} IS NOT NULL)`,
    ),
    // A named source belongs to the provider beside it.
    foreignKey({
      name: 'indicator_version_source_source_fk',
      columns: [t.sourceId, t.providerId],
      foreignColumns: [dataProviderSource.id, dataProviderSource.providerId],
    }),
    unique('indicator_version_source_pair_unique')
      .on(t.indicatorVersionId, t.part, t.dataValuePosition, t.providerId, t.sourceId)
      .nullsNotDistinct(),
  ],
);

/**
 * The one definition of "the published version": an indicator may hold several, and this
 * is the most recently published one, ties broken by id (UUIDv7, so creation order). The
 * `published` views and the internal reads join this rather than restating the rule, then
 * join `indicator_version` by `id` for the columns. It names the version and nothing else,
 * so a new version column never changes its definition or the views built on it.
 * Postgres pushes an `indicator_id` predicate into the DISTINCT ON, so a lookup by
 * indicator costs the same as it would against the table.
 *
 * Built on a QueryBuilder of its own: the one `.as()` would hand a callback carries no
 * casing, and drizzle-kit would then render the select list under the TypeScript names.
 */
export const currentPublishedVersion = pgView('current_published_version').as(
  new QueryBuilder({ casing: 'snake_case' })
    .selectDistinctOn([indicatorVersion.indicatorId], {
      id: indicatorVersion.id,
      indicatorId: indicatorVersion.indicatorId,
    })
    .from(indicatorVersion)
    .where(eq(indicatorVersion.status, 'published'))
    .orderBy(
      asc(indicatorVersion.indicatorId),
      desc(indicatorVersion.publishedAt),
      desc(indicatorVersion.id),
    ),
);
