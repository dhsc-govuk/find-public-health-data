import { AGE_UNITS } from '@fphd/utils/age-range';
import { CI_CONFIDENCE_LEVELS } from '@fphd/utils/ci-confidence-level';
import {
  GAP_OBJECTS,
  MEASURES,
  RATE_OBJECTS,
  RATIO_FORMATS,
  type RatePer,
} from '@fphd/utils/counts-and-values';
import type { ObservationPeriodType, SeriesPeriodType } from '@fphd/utils/observation-series';
import { OFFICIAL_STATISTICS_DESIGNATIONS } from '@fphd/utils/official-statistics';
import { ROLLING_FREQUENCIES, TIME_PERIODS, YEAR_TYPES } from '@fphd/utils/period-type';
import { GOAL_POLARITIES, POLARITIES } from '@fphd/utils/polarity';
import { GOAL_LOWER_COMPARISONS, GOAL_UPPER_COMPARISONS } from '@fphd/utils/policy-goal';
import type { TrendSummary } from '@fphd/utils/recent-trend';
import { INDICATOR_SOURCE_PARTS } from '@fphd/utils/source-part';
import { STANDARD_DIMENSIONS } from '@fphd/utils/standard-dimension';
import { UPDATE_FREQUENCIES } from '@fphd/utils/update-frequency';
import type { FingertipsFormatting } from '@fphd/utils/value-type-and-unit';
import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  type PgSchema,
  pgSchema,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { ObservationSeriesVariant } from './cache.ts';

/**
 * The only objects `public_api` may read. The views carry the predicates that keep an
 * unpublished indicator and observations before its start date out, so no query has to remember
 * them. Legacy definitions stay declared as existing so drizzle-kit leaves their SQL intact.
 * Exports are prefixed because the table names are taken. Column names are spelled out:
 * drizzle keys its casing cache on the unqualified relation name, so a view sharing a
 * table's name would otherwise inherit that table's column list.
 */
export const publishedSchema = pgSchema('published');

export const publishedSubtopic = publishedSchema
  .view('subtopic', {
    id: uuid('id').notNull(),
    topicId: uuid('topic_id').notNull(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  })
  .existing();

export const publishedTopic = publishedSchema
  .view('topic', {
    id: uuid('id').notNull(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  })
  .existing();

/** The page content of each live topic. */
export const publishedTopicContent = publishedSchema
  .view('topic_content', {
    topicId: uuid('topic_id').notNull(),
    officialStatistics: text('official_statistics'),
    reports: text('reports'),
    regionalAndLocal: text('regional_and_local'),
    otherInformation: text('other_information'),
  })
  .existing();

/** Every slug a topic has carried, so a topic's earlier addresses resolve. */
export const publishedTopicSlug = publishedSchema
  .view('topic_slug', {
    slug: text('slug').notNull(),
    topicId: uuid('topic_id').notNull(),
  })
  .existing();

export const publishedClassification = publishedSchema
  .view('classification', {
    id: uuid('id').notNull(),
    dimension: text('dimension').notNull(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  })
  .existing();

export const publishedValueType = publishedSchema
  .view('value_type', { id: uuid('id').notNull(), name: text('name').notNull() })
  .existing();

export const publishedCiMethod = publishedSchema
  .view('ci_method', {
    id: uuid('id').notNull(),
    name: text('name').notNull(),
  })
  .existing();

export const publishedComparatorMethod = publishedSchema
  .view('comparator_method', { id: uuid('id').notNull(), name: text('name').notNull() })
  .existing();

export const publishedDataSource = publishedSchema
  .view('data_source', { id: uuid('id').notNull(), name: text('name').notNull(), url: text('url') })
  .existing();

export const publishedDataProvider = publishedSchema
  .view('data_provider', { id: uuid('id').notNull(), name: text('name').notNull() })
  .existing();

export const publishedDataProviderSource = publishedSchema
  .view('data_provider_source', {
    id: uuid('id').notNull(),
    providerId: uuid('provider_id').notNull(),
    name: text('name').notNull(),
  })
  .existing();

export const publishedDimensionType = publishedSchema
  .view('dimension_type', {
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    dimensionClass: text('dimension_class').notNull(),
    classificationScheme: text('classification_scheme'),
    granularity: text('granularity'),
    isRequired: boolean('is_required').notNull(),
  })
  .existing();

export const publishedDimensionValue = publishedSchema
  .view('dimension_value', {
    id: uuid('id').notNull(),
    dimensionTypeId: uuid('dimension_type_id').notNull(),
    parentId: uuid('parent_id'),
    name: text('name').notNull(),
    code: text('code'),
    sortOrder: integer('sort_order').notNull(),
    isAggregate: boolean('is_aggregate').notNull(),
  })
  .existing();

export const publishedDimensionValueAgeRange = publishedSchema
  .view('dimension_value_age_range', {
    id: uuid('id').notNull(),
    ageFromValue: smallint('age_from_value').notNull(),
    ageFromUnit: text('age_from_unit', { enum: AGE_UNITS }).notNull(),
    ageUnderValue: smallint('age_under_value'),
    ageUnderUnit: text('age_under_unit', { enum: AGE_UNITS }),
  })
  .existing();

/** How the public API names each dimension type: see `dimension_type_public`. */
export const publishedDimensionTypePublic = publishedSchema
  .view('dimension_type_public', {
    id: uuid('id').notNull(),
    standardDimension: text('standard_dimension', { enum: STANDARD_DIMENSIONS }),
    slug: text('slug'),
  })
  .existing();

export const publishedDimensionValuePublic = publishedSchema
  .view('dimension_value_public', {
    id: uuid('id').notNull(),
    slug: text('slug').notNull(),
    deprivationGroup: smallint('deprivation_group'),
  })
  .existing();

export const publishedDeprivationScheme = publishedSchema
  .view('deprivation_scheme', {
    id: uuid('id').notNull(),
    release: text('release').notNull(),
    ranked: text('ranked').notNull(),
    within: text('within').notNull(),
    boundaries: text('boundaries'),
    groups: smallint('groups').notNull(),
  })
  .existing();

export const publishedAreaType = publishedSchema
  .view('area_type', {
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    hierarchyType: text('hierarchy_type').notNull(),
    displayGroup: text('display_group'),
    displayOrder: integer('display_order'),
  })
  .existing();

export const publishedCoreDataVersion = publishedSchema
  .view('core_data_version', {
    digest: text('digest').notNull(),
  })
  .existing();

/** When a live-data package last changed the data, or null before the first. */
export const publishedDataMigrationVersion = publishedSchema
  .view('data_migration_version', {
    appliedAt: timestamp('applied_at', { withTimezone: true }),
  })
  .existing();

export const publishedAreaLevel = publishedSchema
  .view('area_level', {
    id: uuid('id').notNull(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    hierarchy: text('hierarchy'),
    displayOrder: integer('display_order').notNull(),
    parentLevels: text('parent_levels').array().notNull(),
    areaTypeIds: uuid('area_type_ids').array().notNull(),
  })
  .existing();

export const publishedArea = publishedSchema
  .view('area', {
    id: uuid('id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    areaTypeId: uuid('area_type_id').notNull(),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
    isCurrent: boolean('is_current').notNull(),
  })
  .existing();

export const publishedAreaRelationship = publishedSchema
  .view('area_relationship', {
    id: uuid('id').notNull(),
    parentAreaId: uuid('parent_area_id').notNull(),
    childAreaId: uuid('child_area_id').notNull(),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
  })
  .existing();

export const publishedAreaNeighbour = publishedSchema
  .view('area_neighbour', {
    id: uuid('id').notNull(),
    areaId: uuid('area_id').notNull(),
    neighbourAreaId: uuid('neighbour_area_id').notNull(),
    scheme: text('scheme').notNull(),
    position: integer('position').notNull(),
  })
  .existing();

export const publishedNoteType = publishedSchema
  .view('note_type', {
    id: uuid('id').notNull(),
    text: text('text').notNull(),
    category: text('category').notNull(),
  })
  .existing();

export const publishedNoteTypePublic = publishedSchema
  .view('note_type_public', { id: uuid('id').notNull(), code: text('code').notNull() })
  .existing();

/**
 * Every batch in the list of a current published version, with the date the version's data starts.
 * As a scalar subquery it runs once for a whole query, however many observations are read. Joining
 * to these tables instead made one indicator's data API more than 20 times slower.
 */
const PUBLISHED_BATCHES = sql`(
        SELECT jsonb_object_agg(b.upload_batch_id, COALESCE(v.published_from, '-infinity'::date))
        FROM public.current_published_version cpv
        JOIN public.indicator_version v ON v.id = cpv.id
        JOIN public.indicator_version_batch b ON b.indicator_version_id = cpv.id
      )`;

function observationView(schema: PgSchema<string>) {
  const view = schema.view('observation', {
    id: uuid('id').notNull(),
    indicatorId: uuid('indicator_id').notNull(),
    areaId: uuid('area_id').notNull(),
    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    value: doublePrecision('value'),
    count: doublePrecision('count'),
    numerator: doublePrecision('numerator'),
    denominator: doublePrecision('denominator'),
    denominator2: doublePrecision('denominator_2'),
    lowerCi95: doublePrecision('lower_ci_95'),
    upperCi95: doublePrecision('upper_ci_95'),
    lowerCi998: doublePrecision('lower_ci_998'),
    upperCi998: doublePrecision('upper_ci_998'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    dimensionKey: text('dimension_key').notNull(),
    periodType: text('period_type').$type<ObservationPeriodType>(),
  });

  return schema.schemaName === 'published'
    ? view.as(sql`SELECT o.id, o.indicator_id, o.area_id, o.from_date, o.to_date, o.value,
        o.count, o.denominator, o.denominator_2, o.lower_ci_95, o.upper_ci_95,
        o.lower_ci_998, o.upper_ci_998, o.created_at, o.numerator, o.dimension_key, o.period_type
      FROM public.observation o
      WHERE o.is_current_series
        AND o.from_date >= (${PUBLISHED_BATCHES} ->> o.upload_batch_id::text)::date
        AND NOT EXISTS (
          SELECT 1 FROM public.observation_superseded s
          WHERE s.observation_id = o.id AND ${PUBLISHED_BATCHES} ? s.superseded_by::text
        )`)
    : view.existing();
}

/**
 * The published views that depend on which version of an indicator is visible, declared in the
 * schema given. The internal apps declare the same views in another schema, whose definitions
 * choose a different version, and run the same queries on them.
 */
export function createVersionedViews(schema: PgSchema<string>) {
  return {
    indicatorGrouping: schema
      .view('indicator_grouping', {
        id: uuid('id').notNull(),
        indicatorId: uuid('indicator_id').notNull(),
        sexId: uuid('sex_id'),
        ageId: uuid('age_id'),
        yearRange: integer('year_range').notNull(),
        periodKind: text('period_kind', { enum: ['annual', 'quarterly', 'monthly'] }).notNull(),
      })
      .as(sql`SELECT g.* FROM public.indicator_grouping g
        WHERE g.indicator_id IN (SELECT id FROM ${sql.identifier(schema.schemaName)}.indicator)`),
    observationSeriesBatch: schema
      .view('observation_series_batch', {
        version: integer('version').notNull(),
        trend: jsonb('trend').$type<TrendSummary>(),
        latestPeriod: date('latest_period'),
        indicatorId: uuid('indicator_id').notNull(),
      })
      .existing(),
    observationSeries: schema
      .view('observation_series', {
        indicatorId: uuid('indicator_id').notNull(),
        areaId: uuid('area_id').notNull(),
        dimensionKey: text('dimension_key').notNull(),
        sex: text('sex').notNull(),
        periodType: text('period_type').$type<SeriesPeriodType>().notNull(),
        variants: jsonb('variants').$type<ObservationSeriesVariant[]>().notNull(),
        latestObservationId: uuid('latest_observation_id').notNull(),
        rankingObservationId: uuid('ranking_observation_id'),
        recentObservationIds: uuid('recent_observation_ids').array().notNull(),
        sparklineObservationIds: uuid('sparkline_observation_ids').array(),
        trend: jsonb('trend').$type<TrendSummary>(),
      })
      .existing(),
    indicator: schema
      .view('indicator', {
        id: uuid('id').notNull(),
        shortId: integer('short_id').notNull(),
        dataUpdatedAt: timestamp('data_updated_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
        // A version is complete before it can be published, so the public surface always has a name.
        name: text('name').notNull(),
        // The canonical slug: the one the latest published version carries.
        slug: text('slug').notNull(),
        valueTypeId: uuid('value_type_id'),
        hasCount: boolean('has_count'),
        countMeasure: text('count_measure', { enum: MEASURES }),
        countMeasureDetail: text('count_measure_detail'),
        countIsEstimate: boolean('count_is_estimate'),
        ratePer: integer('rate_per').$type<RatePer>(),
        rateObject: text('rate_object', { enum: RATE_OBJECTS }),
        rateObjectDetail: text('rate_object_detail'),
        valueSameAsCount: boolean('value_same_as_count'),
        valueMeasure: text('value_measure', { enum: MEASURES }),
        valueMeasureDetail: text('value_measure_detail'),
        gapObject: text('gap_object', { enum: GAP_OBJECTS }),
        gapObjectDetail: text('gap_object_detail'),
        ratioFormat: text('ratio_format', { enum: RATIO_FORMATS }),
        timePeriods: text('time_periods', { enum: TIME_PERIODS }).array(),
        multipleYearsCount: smallint('multiple_years_count'),
        multipleYearsYearType: text('multiple_years_year_type', { enum: YEAR_TYPES }),
        multipleYearsEndDay: smallint('multiple_years_end_day'),
        multipleYearsEndMonth: smallint('multiple_years_end_month'),
        yearType: text('year_type', { enum: YEAR_TYPES }),
        yearEndDay: smallint('year_end_day'),
        yearEndMonth: smallint('year_end_month'),
        dateRangeStartDay: smallint('date_range_start_day'),
        dateRangeStartMonth: smallint('date_range_start_month'),
        dateRangeEndDay: smallint('date_range_end_day'),
        dateRangeEndMonth: smallint('date_range_end_month'),
        periodsRolling: boolean('periods_rolling'),
        rollingFrequency: text('rolling_frequency', { enum: ROLLING_FREQUENCIES }),
        valuesCumulative: boolean('values_cumulative'),
        ciMethodId: uuid('ci_method_id'),
        polarity: text('polarity', { enum: POLARITIES }),
        updateFrequency: text('update_frequency', { enum: UPDATE_FREQUENCIES }),
        updateFrequencyReason: text('update_frequency_reason'),
        updateFrequencyText: text('update_frequency_text'),
        updateFrequencyYears: smallint('update_frequency_years'),
        comparatorMethodId: uuid('comparator_method_id'),
        hasGoalBenchmark: boolean('has_goal_benchmark'),
        ciConfidenceLevel: text('ci_confidence_level', { enum: CI_CONFIDENCE_LEVELS }),
        definition: text('definition'),
        rationale: text('rationale'),
        standardMethodUsed: boolean('standard_method_used'),
        methodology: text('methodology'),
        numeratorDefinition: text('numerator_definition'),
        numeratorDisclosureControlDetail: text('numerator_disclosure_control_detail'),
        denominatorDefinition: text('denominator_definition'),
        denominatorDisclosureControlDetail: text('denominator_disclosure_control_detail'),
        caveatsDetail: text('caveats_detail'),
        otherNotesDetail: text('other_notes_detail'),
        dataSourceId: uuid('data_source_id'),
        updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
        // The view joins only indicators with a published version, and
        // `indicator_version_published_at_check` gives every published version a `published_at`.
        firstPublishedAt: timestamp('first_published_at', { withTimezone: true }).notNull(),
        lastPublishedAt: timestamp('last_published_at', { withTimezone: true }).notNull(),
        fingertipsFormatting: jsonb('fingertips_formatting').$type<FingertipsFormatting>(),
        officialStatisticsDesignation: text('official_statistics_designation', {
          enum: OFFICIAL_STATISTICS_DESIGNATIONS,
        }),
      })
      .as(sql`
SELECT
  i.id,
  i.short_id,
  i.data_updated_at,
  i.created_at,
  v.name,
  v.slug,
  v.value_type_id,
  v.has_count,
  v.count_measure,
  v.count_measure_detail,
  v.count_is_estimate,
  v.rate_per,
  v.rate_object,
  v.rate_object_detail,
  v.value_same_as_count,
  v.value_measure,
  v.value_measure_detail,
  v.gap_object,
  v.gap_object_detail,
  v.ratio_format,
  v.time_periods,
  v.multiple_years_count,
  v.multiple_years_year_type,
  v.multiple_years_end_day,
  v.multiple_years_end_month,
  v.year_type,
  v.year_end_day,
  v.year_end_month,
  v.date_range_start_day,
  v.date_range_start_month,
  v.date_range_end_day,
  v.date_range_end_month,
  v.periods_rolling,
  v.rolling_frequency,
  v.values_cumulative,
  v.ci_method_id,
  v.polarity,
  v.update_frequency,
  v.update_frequency_reason,
  v.update_frequency_text,
  v.update_frequency_years,
  v.comparator_method_id,
  v.has_goal_benchmark,
  v.ci_confidence_level,
  v.definition,
  v.rationale,
  v.standard_method_used,
  v.methodology,
  v.numerator_definition,
  v.numerator_disclosure_control_detail,
  v.denominator_definition,
  v.denominator_disclosure_control_detail,
  v.caveats_detail,
  v.other_notes_detail,
  v.data_source_id,
  v.updated_at,
  p.first_published_at,
  p.last_published_at,
  v.fingertips_formatting,
  v.official_statistics_designation
FROM indicator i
JOIN current_published_version cpv ON cpv.indicator_id = i.id
JOIN indicator_version v ON v.id = cpv.id
CROSS JOIN LATERAL (
  SELECT min(pv.published_at) AS first_published_at, max(pv.published_at) AS last_published_at
  FROM indicator_version pv
  WHERE pv.indicator_id = i.id
) p
      `),
    /** The policy goals of each published indicator, in the order the publisher gave them. */
    indicatorGoal: schema
      .view('indicator_goal', {
        indicatorId: uuid('indicator_id').notNull(),
        position: smallint('position').notNull(),
        lowerComparison: text('lower_comparison', { enum: GOAL_LOWER_COMPARISONS }).notNull(),
        lowerValue: doublePrecision('lower_value').notNull(),
        upperComparison: text('upper_comparison', { enum: GOAL_UPPER_COMPARISONS }),
        upperValue: doublePrecision('upper_value'),
        polarity: text('polarity', { enum: GOAL_POLARITIES }).notNull(),
        policyDetail: text('policy_detail'),
      })
      .as(sql`
SELECT
  cpv.indicator_id,
  g.position,
  g.lower_comparison,
  g.lower_value,
  g.upper_comparison,
  g.upper_value,
  g.polarity,
  g.policy_detail
FROM current_published_version cpv
JOIN indicator_version_goal g ON g.indicator_version_id = cpv.id
      `),
    /**
     * The summaries of published updates, each with the time its version was published: every
     * update but one the core team published without visibility in history. Only a published
     * version whose latest submission has a core team decision is here, so a new indicator's first
     * version never is.
     */
    indicatorUpdateSummary: schema
      .view('indicator_update_summary', {
        indicatorId: uuid('indicator_id').notNull(),
        publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
        updateSummary: text('update_summary').notNull(),
      })
      .existing(),
    /** Every slug any published version carries, so an indicator's earlier addresses resolve. */
    indicatorSlug: schema
      .view('indicator_slug', {
        slug: text('slug').notNull(),
        indicatorId: uuid('indicator_id').notNull(),
      })
      .existing(),
    indicatorTopic: schema
      .view('indicator_topic', {
        indicatorId: uuid('indicator_id').notNull(),
        topicId: uuid('topic_id').notNull(),
      })
      .existing(),
    /** The indicators each live topic highlights, while their published version has the topic. */
    topicHighlight: schema
      .view('topic_highlight', {
        topicId: uuid('topic_id').notNull(),
        indicatorId: uuid('indicator_id').notNull(),
      })
      .existing(),
    indicatorSubtopic: schema
      .view('indicator_subtopic', {
        indicatorId: uuid('indicator_id').notNull(),
        topicId: uuid('topic_id').notNull(),
        subtopicId: uuid('subtopic_id').notNull(),
      })
      .existing(),
    indicatorClassification: schema
      .view('indicator_classification', {
        indicatorId: uuid('indicator_id').notNull(),
        classificationId: uuid('classification_id').notNull(),
      })
      .existing(),
    /**
     * The providers and sources of each published indicator's numerator, denominator and data
     * values. A data value's sources name its position.
     */
    indicatorSource: schema
      .view('indicator_source', {
        indicatorId: uuid('indicator_id').notNull(),
        part: text('part', { enum: INDICATOR_SOURCE_PARTS }).notNull(),
        position: smallint('position').notNull(),
        providerId: uuid('provider_id').notNull(),
        sourceId: uuid('source_id'),
        dataValuePosition: smallint('data_value_position'),
      })
      .existing(),
    /** The data values of each published indicator without a numerator and denominator. */
    indicatorDataValue: schema
      .view('indicator_data_value', {
        indicatorId: uuid('indicator_id').notNull(),
        position: smallint('position').notNull(),
        definition: text('definition'),
        disclosureControlDetail: text('disclosure_control_detail'),
      })
      .existing(),
    /**
     * The GOV.UK research and statistics links of each published indicator, latest first, each
     * with when the version that added it was published.
     */
    indicatorResearchLink: schema
      .view('indicator_research_link', {
        indicatorId: uuid('indicator_id').notNull(),
        position: smallint('position').notNull(),
        url: text('url').notNull(),
        linkText: text('link_text').notNull(),
        publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
      })
      .existing(),
    observation: observationView(schema),
    observationDimension: schema
      .view('observation_dimension', {
        observationId: uuid('observation_id').notNull(),
        dimensionValueId: uuid('dimension_value_id').notNull(),
        dimensionTypeId: uuid('dimension_type_id').notNull(),
      })
      .existing(),
    observationNote: schema
      .view('observation_note', {
        observationId: uuid('observation_id').notNull(),
        noteTypeId: uuid('note_type_id').notNull(),
      })
      .existing(),
    availableData: schema
      .view('available_data', {
        indicatorId: uuid('indicator_id').notNull(),
        areaTypeId: uuid('area_type_id').notNull(),
        areaTypeName: text('area_type_name').notNull(),
        areaCount: integer('area_count').notNull(),
      })
      .existing(),
    observationRange: schema
      .view('observation_range', {
        indicatorId: uuid('indicator_id').notNull(),
        displayGroup: text('display_group').notNull(),
        fromDate: date('from_date').notNull(),
        toDate: date('to_date').notNull(),
        segment: text('segment').notNull(),
        min: doublePrecision('min').notNull(),
        max: doublePrecision('max').notNull(),
        p25: doublePrecision('p25'),
        p75: doublePrecision('p75'),
        quintileCutoffs: doublePrecision('quintile_cutoffs').array(),
      })
      .existing(),
  };
}

const publishedVersionedViews = createVersionedViews(publishedSchema);

export const {
  indicatorGrouping: publishedIndicatorGrouping,
  observationSeriesBatch: publishedObservationSeriesBatch,
  observationSeries: publishedObservationSeries,
  indicator: publishedIndicator,
  indicatorGoal: publishedIndicatorGoal,
  indicatorUpdateSummary: publishedIndicatorUpdateSummary,
  indicatorSlug: publishedIndicatorSlug,
  indicatorTopic: publishedIndicatorTopic,
  indicatorSubtopic: publishedIndicatorSubtopic,
  topicHighlight: publishedTopicHighlight,
  indicatorClassification: publishedIndicatorClassification,
  indicatorSource: publishedIndicatorSource,
  indicatorDataValue: publishedIndicatorDataValue,
  indicatorResearchLink: publishedIndicatorResearchLink,
  observation: publishedObservation,
  observationDimension: publishedObservationDimension,
  observationNote: publishedObservationNote,
  availableData: publishedAvailableData,
  observationRange: publishedObservationRange,
} = publishedVersionedViews;

export const publishedAreaCategory = publishedSchema
  .view('area_category', {
    areaId: uuid('area_id').notNull(),
    dimensionValueId: uuid('dimension_value_id').notNull(),
  })
  .existing();

/**
 * Every published view, keyed by its name. The repository functions read whichever set of views
 * they are given, so the same queries can run on another schema's views of the same shape.
 */
export const publishedViews = {
  area: publishedArea,
  areaCategory: publishedAreaCategory,
  areaNeighbour: publishedAreaNeighbour,
  areaRelationship: publishedAreaRelationship,
  areaType: publishedAreaType,
  ciMethod: publishedCiMethod,
  classification: publishedClassification,
  comparatorMethod: publishedComparatorMethod,
  dataProvider: publishedDataProvider,
  dataProviderSource: publishedDataProviderSource,
  dataSource: publishedDataSource,
  dimensionType: publishedDimensionType,
  dimensionValue: publishedDimensionValue,
  dimensionValueAgeRange: publishedDimensionValueAgeRange,
  noteType: publishedNoteType,
  subtopic: publishedSubtopic,
  topic: publishedTopic,
  topicContent: publishedTopicContent,
  topicSlug: publishedTopicSlug,
  valueType: publishedValueType,
  ...publishedVersionedViews,
};

export type ViewSet = typeof publishedViews;
