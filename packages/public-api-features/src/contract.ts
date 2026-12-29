import { z } from '@fphd/config/zod';
import { ISO_AGE_DURATION } from '@fphd/utils/age-range';
import { CI_CONFIDENCE_LEVELS } from '@fphd/utils/ci-confidence-level';
import { CONTROL_CHARACTER } from '@fphd/utils/control-character';
import { MEASURES } from '@fphd/utils/counts-and-values';
import { INDICATOR_DATA_STATES, INDICATOR_QUESTIONS } from '@fphd/utils/indicator-page';
import {
  isObservationPeriodType,
  type ObservationPeriodType,
} from '@fphd/utils/observation-series';
import { PUBLIC_YEAR_TYPES, ROLLING_FREQUENCIES } from '@fphd/utils/period-type';
import { GOAL_POLARITIES, POLARITIES } from '@fphd/utils/polarity';
import { GOAL_LOWER_COMPARISONS, GOAL_UPPER_COMPARISONS } from '@fphd/utils/policy-goal';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@fphd/utils/slug';
import { tidyName } from '@fphd/utils/tidy-name';
import {
  UPDATE_FREQUENCIES,
  UPDATE_FREQUENCY_MAX_YEARS,
  UPDATE_FREQUENCY_MIN_YEARS,
} from '@fphd/utils/update-frequency';

// One selection contains up to 19 picked areas and England for comparison.
export const MAX_SELECTED_AREAS = 19;
export const MAX_AREA_CODES_PER_REQUEST = MAX_SELECTED_AREAS + 1;
/** Enough for every upper tier council in the largest region to be highlighted at once. */
export const MAX_NEIGHBOUR_AREAS_PER_REQUEST = 200;
export const MAX_RANKING_AREAS = 500;
export const MAX_AREA_GROUPS_PER_REQUEST = 20;
export const MAX_AREA_NAME_LENGTH = 100;
export const MAX_AREA_PREVIEW = 101;
export const DEFAULT_AREA_SEARCH_RESULTS = 50;
export const MAX_AREA_SEARCH_RESULTS = 100;
/** Fingertips codes for some area types join letters and digits with _ . or - ('Cl_L3_1a1', 'M-NMW'). */
export const AREA_CODE_RE = /^[A-Z0-9]+(?:[_.-][A-Z0-9]+)*$/i;
export const MAX_INDICATOR_QUERY_LENGTH = 200;
export const DEFAULT_INDICATOR_SEARCH_RESULTS = 20;
export const MAX_INDICATOR_SEARCH_RESULTS = 100;
export const MAX_INDICATOR_FILTER_RESULTS = 200;
export const MAX_TABLE_INDICATORS_PER_REQUEST = 20;
export const MAX_FILTER_LABEL_LENGTH = 500;
export const MAX_FILTER_VALUE_LENGTH = 100;
export const MAX_FILTER_VALUES = 100;

export const indicatorDataQuerySchema = z.object({
  observationHistory: z
    .enum(['recentPerSeries', 'latestPerSeries', 'lastEightPeriodsPerSeries'])
    .catch('recentPerSeries'),
});

export type ObservationHistory = z.infer<typeof indicatorDataQuerySchema>['observationHistory'];

export const indicatorPeriodFiltersSchema = z.object({
  fromYear: z
    .string()
    .regex(/^[12]\d{3}$/)
    .catch(''),
  toYear: z
    .string()
    .regex(/^[12]\d{3}$/)
    .catch(''),
  updatedWithin: z.enum(['', '3', '6', '12']).catch(''),
});

const CONTROL_CHARACTERS = new RegExp(CONTROL_CHARACTER, 'gu');

/**
 * A free-text query as the API searches it: each control character a space, each run of
 * whitespace one space, trimmed and cut to `max`. A query of control characters alone is empty.
 */
export function queryText(value: unknown, max: number): string {
  return typeof value === 'string'
    ? tidyName(value.replaceAll(CONTROL_CHARACTERS, ' ')).slice(0, max)
    : '';
}

/**
 * A `limit` query parameter as a whole number from 1 up to `max`. A larger number is cut to
 * `max`. A missing or malformed value returns undefined, so the caller picks the default.
 */
export function queryLimit(value: unknown, max: number): number | undefined {
  return typeof value === 'string' && /^[1-9]\d*$/.test(value)
    ? Math.min(Number(value), max)
    : undefined;
}

export function pickAreaCodes(value: unknown, limit = MAX_AREA_CODES_PER_REQUEST): string[] {
  return [
    ...new Set(
      (Array.isArray(value) ? value : [value]).filter(
        (code): code is string =>
          typeof code === 'string' &&
          code.length <= MAX_AREA_NAME_LENGTH &&
          AREA_CODE_RE.test(code),
      ),
    ),
  ].slice(0, limit);
}

/**
 * The wire contract for the public API, defined once and imported by both sides: the
 * routers build responses to these shapes, and the web app's loaders parse against them.
 *
 * This module deliberately imports nothing but zod — it is exposed on its own subpath so a
 * web app can depend on the contract without pulling Express or the database package into
 * its module graph.
 *
 * Timestamps cross the wire as ISO strings (Express serialises Date that way), so the
 * schemas describe what a client actually receives, not the server-side row type.
 */
export const topicSummarySchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const topicSummaryListSchema = z.array(topicSummarySchema);

/**
 * The markdown each section of a topic's More information tab shows, null when the section has
 * none. The topic's overview summary is its `description`, also markdown.
 */
export const topicContentSchema = z.object({
  officialStatistics: z.string().min(1).nullable(),
  reports: z.string().min(1).nullable(),
  regionalAndLocal: z.string().min(1).nullable(),
  otherInformation: z.string().min(1).nullable(),
});

export const topicDetailSchema = topicSummarySchema.extend({
  content: topicContentSchema,
  /** The indicators the topic highlights, by name. There is no limit on how many. */
  highlightedShortIds: z.array(z.number().int().positive()).optional(),
  subtopics: z.array(z.object({ slug: z.string().min(1), title: z.string().min(1) })).optional(),
});

export const frameworkSummarySchema = topicSummarySchema.omit({ createdAt: true, updatedAt: true });
export const frameworkSummaryListSchema = z.array(frameworkSummarySchema);
export const frameworkDetailSchema = frameworkSummarySchema.extend({
  classificationSlug: z.string().min(1),
});
export type FrameworkSummary = z.infer<typeof frameworkSummarySchema>;

export const topicTrendSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  better: z.number().int().nonnegative(),
  worse: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  increasing: z.number().int().nonnegative(),
  decreasing: z.number().int().nonnegative(),
  unavailable: z.number().int().nonnegative(),
});

/** The indicator's canonical slug: what a link to it is built from. */
export const indicatorSlugSchema = z.string().min(1).max(SLUG_MAX_LENGTH).regex(SLUG_PATTERN);

// No row id: the UUID is internal, and a caller addresses an indicator by its short id or slug.
export const indicatorSummarySchema = z.object({
  shortId: z.number().int(),
  slug: indicatorSlugSchema,
  name: z.string().min(1),
});

export const indicatorListResponseSchema = z.object({
  indicators: z.array(indicatorSummarySchema),
});

export const indicatorSourceSchema = z.object({
  name: z.string().min(1),
  url: z.string().nullable(),
});

export const indicatorProviderSourceSchema = z.object({
  provider: z.string().min(1),
  source: z.string().min(1).nullable(),
});

/** The first policy goal the publisher gave. Its bands are described in `@fphd/utils/policy-goal`. */
export const indicatorGoalSchema = z.object({
  lower: z.number(),
  lowerComparison: z.enum(GOAL_LOWER_COMPARISONS),
  upper: z.number().nullable(),
  upperComparison: z.enum(GOAL_UPPER_COMPARISONS).nullable(),
  polarity: z.enum(GOAL_POLARITIES),
  policyDetail: z.string().nullable(),
});

export const indicatorRangeQuerySchema = z.union([
  z.object({
    displayGroup: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => !CONTROL_CHARACTER.test(value)),
    parent: z.undefined().optional(),
    tier: z.undefined().optional(),
    category: z.undefined().optional(),
  }),
  z.object({
    displayGroup: z.undefined().optional(),
    parent: z.undefined().optional(),
    tier: z.undefined().optional(),
    category: z.uuid(),
  }),
  z.object({
    tier: z.enum(['upper', 'lower']),
    parent: z.string().min(1).max(100).regex(AREA_CODE_RE).optional(),
    category: z.undefined().optional(),
    displayGroup: z.undefined().optional(),
  }),
]);

export const indicatorDetailSchema = z.object({
  goal: indicatorGoalSchema.nullable(),
  shortId: z.number().int(),
  slug: indicatorSlugSchema,
  name: z.string().min(1),
  valueType: z.string().min(1),
  /** What the values measure, where the publisher said; a gap in percentage points has no trend. */
  valueMeasure: z.enum(MEASURES).nullable(),
  /** Null when the values have no unit, so none is shown beside them. */
  unit: z.string().min(1).nullable(),
  /** Null for an indicator of quarters, months or date ranges alone, which have no year type. */
  yearType: z.object({ value: z.enum(PUBLIC_YEAR_TYPES), label: z.string().min(1) }).nullable(),
  /** Each kind of time period the indicator has, in words; null until they are answered. */
  timePeriods: z.string().min(1).nullable(),
  /** How often its time periods roll; null for periods that do not roll. */
  rollingFrequency: z.enum(ROLLING_FREQUENCIES).nullable(),
  /** Whether its values are cumulative across time periods; null until answered. */
  valuesCumulative: z.boolean().nullable(),
  /** Null for an indicator imported from Fingertips without a frequency the service can name. */
  updateFrequency: z.enum(UPDATE_FREQUENCIES).nullable(),
  /**
   * Why the indicator has no fixed frequency or will no longer be updated. Null beside any other
   * frequency, and beside those two for an indicator imported without one.
   */
  updateFrequencyReason: z.string().nullable(),
  /** The publisher's own description of how often it is updated, beside "other" only. */
  updateFrequencyText: z.string().nullable(),
  /** The number of years between updates, beside "every-n-years" only. */
  updateFrequencyYears: z
    .number()
    .int()
    .min(UPDATE_FREQUENCY_MIN_YEARS)
    .max(UPDATE_FREQUENCY_MAX_YEARS)
    .nullable(),
  polarity: z.enum(POLARITIES),
  ciMethod: z.string().nullable(),
  ciConfidenceLevel: z.enum(CI_CONFIDENCE_LEVELS).nullable(),
  fingertipsFormatting: z
    .object({
      maximum: z.number().nullable(),
      decimalPlaces: z.number().int().nullable(),
    })
    .nullable()
    .optional(),
  comparatorMethod: z.string().nullable(),
  dataUpdatedAt: z.iso.datetime().nullable(),
  firstPublishedAt: z.iso.datetime(),
  lastPublishedAt: z.iso.datetime(),
  definition: z.string().nullable(),
  rationale: z.string().nullable(),
  methodology: z.string().nullable(),
  numeratorDefinition: z.string().nullable(),
  /** The details of the disclosure control applied to the numerator, where some was. */
  numeratorDisclosureControl: z.string().nullable(),
  denominatorDefinition: z.string().nullable(),
  denominatorDisclosureControl: z.string().nullable(),
  caveats: z.string().nullable(),
  notes: z.string().nullable(),
  dataSource: indicatorSourceSchema.nullable(),
  numeratorSources: z.array(indicatorProviderSourceSchema),
  denominatorSources: z.array(indicatorProviderSourceSchema),
  /** The figures an indicator without a numerator and denominator is calculated from, in order. */
  dataValues: z.array(
    z.object({
      sources: z.array(indicatorProviderSourceSchema),
      definition: z.string().nullable(),
      disclosureControl: z.string().nullable(),
    }),
  ),
  publishedGroupings: z.array(
    z.object({
      sex: z.string().nullable(),
      age: z.string(),
      yearRange: z.number().int(),
      periodKind: z.enum(['annual', 'quarterly', 'monthly']),
    }),
  ),
  areaTypes: z.array(z.object({ name: z.string().min(1), areaCount: z.number().int() })),
  topics: z.array(
    z.object({
      slug: z.string().min(1),
      title: z.string().min(1),
      subtopics: z
        .array(z.object({ slug: z.string().min(1), title: z.string().min(1) }))
        .optional(),
    }),
  ),
  classifications: z.array(
    z.object({
      dimension: z.string().min(1),
      slug: z.string().min(1),
      name: z.string().min(1),
    }),
  ),
  /** The summaries of the published updates visible in history, newest first. */
  updateSummaries: z.array(z.object({ publishedAt: z.iso.datetime(), summary: z.string().min(1) })),
  /** The GOV.UK research and statistics links, latest first. */
  researchLinks: z.array(
    z.object({
      url: z.string().min(1),
      linkText: z.string().min(1),
      publishedAt: z.iso.datetime(),
    }),
  ),
});

/**
 * The detail as the indicator page reads it, which a preview of a draft may leave incomplete.
 * The public detail is one of these with neither `unanswered` nor `dataState`, so the page shows
 * a placeholder only where a preview names one.
 */
export const indicatorPageDetailSchema = indicatorDetailSchema.extend({
  valueType: z.string().min(1).nullable(),
  polarity: z.enum(POLARITIES).nullable(),
  /**
   * The questions the draft hasn't answered. A null `unit` shows values alone, unless this names
   * it.
   */
  unanswered: z.array(z.enum(INDICATOR_QUESTIONS)).optional(),
  dataState: z.enum(INDICATOR_DATA_STATES).optional(),
});

/** An age range end, such as `P5Y` or `P28D`. */
const isoAgeDuration = z.string().regex(ISO_AGE_DURATION);

export const indicatorObservationSchema = z.object({
  fromDate: z.string().min(1),
  toDate: z.string().min(1),
  periodType: z.custom<ObservationPeriodType>(isObservationPeriodType).nullable().optional(),
  value: z.number().nullable(),
  lowerCi95: z.number().nullable(),
  upperCi95: z.number().nullable(),
  lowerCi998: z.number().nullable(),
  upperCi998: z.number().nullable(),
  /** The observation's count, or its numerator where it holds no count. */
  count: z.number().nullable(),
  denominator: z.number().nullable(),
  notes: z.array(z.object({ text: z.string().min(1), category: z.string().min(1) })),
  dimensions: z.array(
    z.object({
      type: z.string().min(1),
      value: z.string().min(1),
      dimensionClass: z.string().min(1),
      sortOrder: z.number().int(),
      /** An age value's range, from `ageFrom` to under `ageUnder`, as ISO 8601 durations. */
      ageFrom: isoAgeDuration.optional(),
      /** Absent for an age with no upper limit, such as 85+. */
      ageUnder: isoAgeDuration.optional(),
    }),
  ),
});

export const indicatorAreaDataSchema = z.object({
  areaCode: z.string().min(1),
  areaName: z.string().min(1),
  observations: z.array(indicatorObservationSchema),
  populationKeys: z.array(z.string()).optional(),
});

export const indicatorAreaDataListSchema = z.array(indicatorAreaDataSchema);
export const indicatorTableDataSchema = z.array(
  z.object({
    detail: indicatorDetailSchema,
    areaData: indicatorAreaDataListSchema,
    tableSeries: z
      .array(
        z.object({
          sex: z.string(),
          periodType: z.union([
            z.literal('all'),
            z.custom<ObservationPeriodType>(isObservationPeriodType),
          ]),
          segments: z.record(z.string(), z.string()),
          trends: z.record(z.string(), z.enum(['up', 'down', 'right']).nullable()).optional(),
          headlines: z.record(z.string(), z.boolean()).optional(),
          rowOrder: z.record(z.string(), z.number().int().nonnegative()).optional(),
        }),
      )
      .optional(),
  }),
);

export const indicatorRangeSchema = z.object({
  periods: z.array(
    z.object({
      fromDate: z.string().min(1),
      toDate: z.string().min(1),
      /** Dimension values joined by '|' in dimension-type order; '' when aggregate. */
      segment: z.string(),
      min: z.number(),
      max: z.number(),
      p25: z.number().nullish(),
      p75: z.number().nullish(),
      quintileCutoffs: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullish(),
    }),
  ),
});

export const areaSummarySchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
});

export const areaListSchema = z.array(areaSummarySchema);

export const areaGroupListSchema = z.array(
  z.object({ areaType: z.string().min(1), areas: areaListSchema }),
);

export const areaLookupListSchema = z.array(
  z.object({
    code: z.string().min(1),
    name: z.string().min(1),
    areaType: z.string().min(1),
    displayGroup: z.string().min(1).nullable(),
    benchmarks: z
      .object({
        deprivation: z.array(
          z.object({
            code: z.string().min(1),
            scheme: z.enum(['IMD2025', 'IMD2019']),
            tier: z.enum(['upper', 'lower']),
            dimensionTypeId: z.uuid(),
            dimensionValueId: z.uuid(),
            decile: z.number().int().min(1).max(10),
          }),
        ),
        neighbours: z.array(z.string().min(1)),
        combinedAuthority: areaSummarySchema.nullable(),
      })
      .optional(),
  }),
);

/** The current areas a live postcode falls within. Display groups are null outside the pickers. */
export const postcodeAreasSchema = z.object({
  postcode: z.string().min(1),
  areas: z.array(
    areaSummarySchema.extend({
      areaType: z.string().min(1),
      displayGroup: z.string().min(1).nullable(),
    }),
  ),
});

export const displayGroupListSchema = z.array(z.string().min(1));

export const areaDisplayGroupListSchema = z.array(
  z.object({
    displayGroup: z.string().min(1),
    areas: z.array(areaSummarySchema.extend({ parent: areaSummarySchema.nullable().optional() })),
  }),
);

export const areaNeighbourListSchema = z.array(
  z.object({ code: z.string().min(1), neighbours: z.array(z.string().min(1)) }),
);

const interestPeriodShape = {
  fromDate: z.string().min(1),
  toDate: z.string().min(1),
  periodType: z.custom<ObservationPeriodType>(isObservationPeriodType).nullable(),
};

const indicatorOfInterestSchema = z.object({
  ...indicatorDetailSchema.pick({
    shortId: true,
    slug: true,
    name: true,
    unit: true,
    yearType: true,
    polarity: true,
    comparatorMethod: true,
  }).shape,
  sex: z.string().nullable(),
  ...interestPeriodShape,
  value: z.number(),
  lowerCi95: z.number().nullable(),
  upperCi95: z.number().nullable(),
  englandValue: z.number().nullable(),
  rank: z
    .object({
      best: z.number().int().positive(),
      worst: z.number().int().positive(),
      areas: z.number().int().positive(),
    })
    .nullable(),
  persistentSince: z.object(interestPeriodShape).nullable(),
});

export const indicatorsOfInterestSchema = z.object({
  rankedAreas: z.number().int().nonnegative(),
  indicators: z.array(indicatorOfInterestSchema),
});
export type IndicatorOfInterest = z.infer<typeof indicatorOfInterestSchema>;
export type IndicatorsOfInterest = z.infer<typeof indicatorsOfInterestSchema>;

export const areaParentListSchema = z.array(
  z.object({
    code: z.string().min(1),
    parentCode: z.string().min(1),
    parentName: z.string().min(1),
  }),
);

export type TopicSummary = z.infer<typeof topicSummarySchema>;
export type TopicDetail = z.infer<typeof topicDetailSchema>;
export type TopicTrendSummary = z.infer<typeof topicTrendSummarySchema>;
export type IndicatorSummary = z.infer<typeof indicatorSummarySchema>;
export type IndicatorDetail = z.infer<typeof indicatorDetailSchema>;
export type IndicatorPageDetail = z.infer<typeof indicatorPageDetailSchema>;
export type IndicatorSource = z.infer<typeof indicatorSourceSchema>;
export type IndicatorProviderSource = z.infer<typeof indicatorProviderSourceSchema>;
export type IndicatorObservation = z.infer<typeof indicatorObservationSchema>;
export type IndicatorAreaData = z.infer<typeof indicatorAreaDataSchema>;
export type IndicatorRange = z.infer<typeof indicatorRangeSchema>;
export type IndicatorRangePeriod = IndicatorRange['periods'][number];
export type AreaSummary = z.infer<typeof areaSummarySchema>;
export type AreaWithParent = z.infer<typeof areaDisplayGroupListSchema>[number]['areas'][number];
export type AreaGroup = z.infer<typeof areaGroupListSchema>[number];
export type AreaLookup = z.infer<typeof areaLookupListSchema>[number];
export type AreaParent = z.infer<typeof areaParentListSchema>[number];
export type PostcodeAreas = z.infer<typeof postcodeAreasSchema>;

export const indicatorSearchRowSchema = z.object({
  shortId: z.number().int(),
  slug: indicatorSlugSchema,
  name: z.string().min(1),
  topics: z.array(z.object({ slug: z.string().min(1), title: z.string().min(1) })),
  classifications: z.array(
    z.object({ dimension: z.string().min(1), slug: z.string().min(1), name: z.string().min(1) }),
  ),
  /** England's latest period in the series the topic Data tab shows first; null without one. */
  latestPeriod: z.object({ fromDate: z.iso.date(), toDate: z.iso.date() }).nullable(),
  yearType: indicatorDetailSchema.shape.yearType,
  dataUpdatedAt: indicatorDetailSchema.shape.dataUpdatedAt,
});

export const indicatorSearchResultSchema = z.object({
  total: z.number().int(),
  // The cap the server applied, so the page can say how many of the total it is showing.
  limit: z.number().int(),
  indicators: z.array(indicatorSearchRowSchema),
  page: z.number().int().positive().optional(),
});

export const indicatorFacetsSchema = z.object({
  topics: z.array(z.object({ slug: z.string().min(1), title: z.string().min(1) })),
  classifications: z.array(
    z.object({ dimension: z.string().min(1), slug: z.string().min(1), name: z.string().min(1) }),
  ),
  sources: z.array(z.string().min(1)),
  valueTypes: z.array(z.string().min(1)),
  yearTypes: z.array(z.string().min(1)),
});

export type IndicatorSearchRow = z.infer<typeof indicatorSearchRowSchema>;
export type IndicatorSearchResult = z.infer<typeof indicatorSearchResultSchema>;
export type IndicatorFacets = z.infer<typeof indicatorFacetsSchema>;

const scatterPointsSchema = z.array(
  z.object({
    code: z.string(),
    name: z.string(),
    xPeriod: z.object({
      fromDate: z.iso.date(),
      toDate: z.iso.date(),
      periodType: z.custom<ObservationPeriodType>(isObservationPeriodType).nullable().optional(),
    }),
    yPeriod: z.object({
      fromDate: z.iso.date(),
      toDate: z.iso.date(),
      periodType: z.custom<ObservationPeriodType>(isObservationPeriodType).nullable().optional(),
    }),
    x: z.number(),
    y: z.number(),
  }),
);

export const indicatorScatterSchema = z.object({
  points: scatterPointsSchema,
  variants: z
    .array(
      z.object({ sex: z.string(), axisSexes: z.array(z.string()), points: scatterPointsSchema }),
    )
    .optional(),
  rankings: z.tuple([indicatorAreaDataListSchema, indicatorAreaDataListSchema]).optional(),
});
