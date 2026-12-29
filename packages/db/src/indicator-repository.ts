import type { CiConfidenceLevel } from '@fphd/utils/ci-confidence-level';
import { type Measure, valuesUnit } from '@fphd/utils/counts-and-values';
import { INDICATOR_QUESTIONS, type IndicatorQuestion } from '@fphd/utils/indicator-page';
import type { IndicatorSort } from '@fphd/utils/indicator-sort';
import { ENGLAND_AREA_CODE, type PublishedGrouping } from '@fphd/utils/observation-series';
import type { Period } from '@fphd/utils/period-label';
import {
  type PublicYearType,
  type RollingFrequency,
  shownYearType,
  timePeriodsText,
  yearTypeValuesLabelled,
} from '@fphd/utils/period-type';
import type { Polarity } from '@fphd/utils/polarity';
import type { PolicyGoalBands } from '@fphd/utils/policy-goal';
import { isShortId, SHORT_ID_PATTERN } from '@fphd/utils/short-id';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@fphd/utils/slug';
import type { IndicatorSourcePart } from '@fphd/utils/source-part';
import { standardCalculationMethodOf } from '@fphd/utils/standard-methods';
import type { UpdateFrequency } from '@fphd/utils/update-frequency';
import type { FingertipsFormatting } from '@fphd/utils/value-type-and-unit';
import {
  and,
  asc,
  countDistinct,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  min,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';

import type { DatabaseReader } from './client.ts';
import {
  type IndicatorClassification,
  listClassificationsForIndicators,
  listTopicsForIndicators,
} from './indicator-topic-repository.ts';
import { indicatorTrendDirections } from './indicator-trends.ts';
import { escapeLike } from './like-pattern.ts';
import { observationRangeSql, segmentsByKeySql } from './observation-range-sql.ts';
import { cumulativePeriodsFor } from './observation-series-sql.ts';
import type { ViewSet } from './schema/index.ts';

export interface IndicatorSearchFilters {
  query: string;
  topics: string[];
  subtopics?: string[];
  indicatorTypes: string[];
  lifeStages: string[];
  frameworks: string[];
  populations: string[];
  inequalities: string[];
  displayGroups: string[];
  areaCodes: string[];
  sources: string[];
  valueTypes: string[];
  yearTypes: string[];
  limit: number;
  page?: number | undefined;
  sort?: IndicatorSort | undefined;
  /** The area whose trends and periods a sort goes by, instead of England's and any area's. */
  sortAreaCode?: string | undefined;
  dataFromYear?: number | undefined;
  dataToYear?: number | undefined;
  updatedWithinMonths?: number | undefined;
}

export interface IndicatorSearchRow {
  shortId: number;
  slug: string;
  name: string;
  topics: { slug: string; title: string }[];
  classifications: { dimension: string; slug: string; name: string }[];
  /** England's latest period in the series the topic Data tab shows first; null without one. */
  latestPeriod: Period | null;
  /** Null for an indicator of quarters, months or date ranges alone, which have no year type. */
  yearType: PublicYearType | null;
  dataUpdatedAt: string | null;
}

export interface IndicatorSearchResult {
  total: number;
  limit: number;
  indicators: IndicatorSearchRow[];
  page?: number | undefined;
}

export interface IndicatorFacets {
  topics: { slug: string; title: string }[];
  classifications: { dimension: string; slug: string; name: string }[];
  sources: string[];
  valueTypes: string[];
  yearTypes: string[];
}

export interface PublishedIndicator {
  shortId: number;
  slug: string;
  name: string;
}

/**
 * A query that is a whole number matches that short id exactly; a slug-shaped one matches
 * any slug a published version carries, so an indicator's earlier address finds it too.
 * A slug is never digits only, so a digit run matches a short id or nothing.
 */
function exactIdentifierMatch(db: DatabaseReader, views: ViewSet, query: string) {
  const { indicator, indicatorSlug } = views;
  if (SHORT_ID_PATTERN.test(query)) {
    return isShortId(query) ? eq(indicator.shortId, Number(query)) : sql<boolean>`false`;
  }

  const slug = query.toLowerCase();

  return SLUG_PATTERN.test(slug) && slug.length <= SLUG_MAX_LENGTH
    ? exists(
        db
          .select({ one: sql`1` })
          .from(indicatorSlug)
          .where(and(eq(indicatorSlug.indicatorId, indicator.id), eq(indicatorSlug.slug, slug))),
      )
    : sql<boolean>`false`;
}

function escapedSearchTerms(query: string): string[] {
  return query.trim().split(/\s+/).map(escapeLike);
}

/** The published indicator surface, ordered by name and then short id. */
export async function listPublishedIndicators(
  db: DatabaseReader,
  views: ViewSet,
): Promise<PublishedIndicator[]> {
  const { indicator } = views;
  return db
    .select({ shortId: indicator.shortId, slug: indicator.slug, name: indicator.name })
    .from(indicator)
    .orderBy(asc(indicator.name), asc(indicator.shortId));
}

/** Case-insensitive indicator lookup by name or exact identifier. */
export async function searchPublishedIndicators(
  db: DatabaseReader,
  views: ViewSet,
  query: string,
  limit: number,
): Promise<PublishedIndicator[]> {
  const { indicator } = views;
  const terms = escapedSearchTerms(query);
  const identifierMatch = exactIdentifierMatch(db, views, query.trim());
  return db
    .select({ shortId: indicator.shortId, slug: indicator.slug, name: indicator.name })
    .from(indicator)
    .where(or(identifierMatch, and(...terms.map((term) => ilike(indicator.name, `%${term}%`)))))
    .orderBy(
      sql`case when ${identifierMatch} then 0 when lower(${indicator.name}) = lower(${query}) then 1 when ${indicator.name} ilike ${`${escapeLike(query)}%`} then 2 else 3 end`,
      sql`position(lower(${query}) in lower(${indicator.name}))`,
      asc(indicator.name),
      asc(indicator.shortId),
    )
    .limit(limit);
}

export interface IndicatorSource {
  name: string;
  url: string | null;
}

/** A provider of a figure's data, and its source, if a specific one. */
export interface IndicatorProviderSource {
  provider: string;
  source: string | null;
}

/** One of the figures an indicator without a numerator and denominator is calculated from. */
export interface IndicatorDataValue {
  sources: IndicatorProviderSource[];
  definition: string | null;
  /** The details of the disclosure control applied, where some was. */
  disclosureControl: string | null;
}

/**
 * A GOV.UK research and statistics release the publisher links to, with when the version that
 * added it was published.
 */
interface IndicatorResearchLink {
  url: string;
  linkText: string;
  publishedAt: string;
}

interface IndicatorAreaType {
  name: string;
  areaCount: number;
}

interface IndicatorTopic {
  slug: string;
  title: string;
  subtopics?: { slug: string; title: string }[];
}

export interface IndicatorDetail {
  /** The first policy goal the publisher gave, which the charts, tables and downloads compare with. */
  goal: (PolicyGoalBands & { policyDetail: string | null }) | null;
  shortId: number;
  /** The canonical slug: the one the latest published version carries. */
  slug: string;
  name: string;
  valueType: string;
  /** What the values measure, where the publisher said; a gap in percentage points has no trend. */
  valueMeasure: Measure | null;
  /** As the public reads it beside a value; null when the values have no unit. */
  unit: string | null;
  /** Null for an indicator of quarters, months or date ranges alone, which have no year type. */
  yearType: PublicYearType | null;
  /** Each kind of time period the indicator has, in words; null until they are answered. */
  timePeriods: string | null;
  /** How often its time periods roll; null for periods that do not roll. */
  rollingFrequency: RollingFrequency | null;
  /** Whether its values are cumulative across time periods; null until answered. */
  valuesCumulative: boolean | null;
  updateFrequency: UpdateFrequency | null;
  /**
   * Why an indicator has no fixed frequency or will no longer be updated. Null beside any other
   * frequency, and beside those two for an indicator imported without one.
   */
  updateFrequencyReason: string | null;
  /** The publisher's own description, beside "Other" only. */
  updateFrequencyText: string | null;
  /** The number of years between updates, beside "Frequency of more than 1 year" only. */
  updateFrequencyYears: number | null;
  polarity: Polarity;
  ciMethod: string | null;
  ciConfidenceLevel: CiConfidenceLevel | null;
  fingertipsFormatting?: FingertipsFormatting | null;
  comparatorMethod: string | null;
  dataUpdatedAt: string | null;
  /** When the first published version went live. */
  firstPublishedAt: string;
  /** When the latest published version went live; the same as the first until an update. */
  lastPublishedAt: string;
  definition: string | null;
  rationale: string | null;
  /** How the indicator was calculated: the value type's standard method, or the publisher's own. */
  methodology: string | null;
  numeratorDefinition: string | null;
  /** The details of the disclosure control applied to the numerator, where some was. */
  numeratorDisclosureControl: string | null;
  denominatorDefinition: string | null;
  denominatorDisclosureControl: string | null;
  caveats: string | null;
  notes: string | null;
  dataSource: IndicatorSource | null;
  numeratorSources: IndicatorProviderSource[];
  denominatorSources: IndicatorProviderSource[];
  /** In the order the publisher gave them; empty for an indicator with a numerator and denominator. */
  dataValues: IndicatorDataValue[];
  publishedGroupings: PublishedGrouping[];
  areaTypes: IndicatorAreaType[];
  topics: IndicatorTopic[];
  classifications: IndicatorClassification[];
  /**
   * The summaries of the published updates, other than those published without visibility in
   * history, newest first, each with when its update went live. Empty for an indicator with none, such as an imported one.
   */
  updateSummaries: IndicatorUpdateSummary[];
  /** The GOV.UK research and statistics links, latest first. */
  researchLinks: IndicatorResearchLink[];
}

/**
 * An indicator's detail as the views hold it, which for a draft may leave questions unanswered.
 * A null `unit` means no unit unless `unanswered` names it.
 */
export interface FoundIndicatorDetail extends Omit<IndicatorDetail, 'valueType' | 'polarity'> {
  valueType: string | null;
  polarity: Polarity | null;
  unanswered: IndicatorQuestion[];
}

/**
 * The detail the public page shows, or undefined when the indicator has no value type, unit or
 * polarity. A published version always has all three. An indicator imported without an update
 * frequency is complete, because the public page shows it without one.
 */
export function completeIndicatorDetail({
  unanswered,
  valueType,
  polarity,
  ...detail
}: FoundIndicatorDetail): IndicatorDetail | undefined {
  return valueType === null || polarity === null || unanswered.includes('unit')
    ? undefined
    : { ...detail, valueType, polarity };
}

interface IndicatorUpdateSummary {
  publishedAt: string;
  summary: string;
}

/** The internal id behind a public short id — the one place the external id resolves. */
export async function resolvePublishedIndicatorId(
  db: DatabaseReader,
  views: ViewSet,
  shortId: number,
): Promise<string | undefined> {
  const { indicator } = views;
  const [row] = await db
    .select({ id: indicator.id })
    .from(indicator)
    .where(eq(indicator.shortId, shortId))
    .limit(1);
  return row?.id;
}

/**
 * The internal id behind a slug. Any slug a published version carries resolves, so a link
 * made before a rename still lands on the indicator; the caller lower-cases first.
 */
export async function resolveIndicatorIdBySlug(
  db: DatabaseReader,
  views: ViewSet,
  slug: string,
): Promise<string | undefined> {
  const { indicatorSlug } = views;
  const [row] = await db
    .select({ id: indicatorSlug.indicatorId })
    .from(indicatorSlug)
    .where(eq(indicatorSlug.slug, slug))
    .limit(1);
  return row?.id;
}

/**
 * Everything the indicator page needs in one round trip, as the views hold it. The published
 * views hold only published indicators, so through them an unpublished indicator is
 * indistinguishable from one that does not exist.
 */
export async function getIndicatorDetailById(
  db: DatabaseReader,
  views: ViewSet,
  indicatorId: string,
): Promise<FoundIndicatorDetail | undefined> {
  return (await getIndicatorDetailsByIds(db, views, [indicatorId])).get(indicatorId);
}

/** The details of the indicators the views hold, keeping those that leave questions unanswered. */
export async function getIndicatorDetailsByIds(
  db: DatabaseReader,
  views: ViewSet,
  indicatorIds: string[],
): Promise<Map<string, FoundIndicatorDetail>> {
  const {
    availableData,
    ciMethod,
    comparatorMethod,
    dataProvider,
    dataProviderSource,
    dataSource,
    indicator,
    indicatorDataValue,
    indicatorGoal,
    indicatorResearchLink,
    indicatorSource,
    indicatorUpdateSummary,
    indicatorGrouping,
    dimensionValue,
    valueType,
  } = views;
  if (!indicatorIds.length) return new Map();
  const rows = await db
    .select({
      id: indicator.id,
      shortId: indicator.shortId,
      slug: indicator.slug,
      name: indicator.name,
      valueType: valueType.name,
      valueTypeId: indicator.valueTypeId,
      hasCount: indicator.hasCount,
      countMeasure: indicator.countMeasure,
      countMeasureDetail: indicator.countMeasureDetail,
      ratePer: indicator.ratePer,
      rateObject: indicator.rateObject,
      rateObjectDetail: indicator.rateObjectDetail,
      valueSameAsCount: indicator.valueSameAsCount,
      valueMeasure: indicator.valueMeasure,
      valueMeasureDetail: indicator.valueMeasureDetail,
      gapObject: indicator.gapObject,
      gapObjectDetail: indicator.gapObjectDetail,
      ratioFormat: indicator.ratioFormat,
      ...timePeriodColumns(indicator),
      valuesCumulative: indicator.valuesCumulative,
      updateFrequency: indicator.updateFrequency,
      updateFrequencyReason: indicator.updateFrequencyReason,
      updateFrequencyText: indicator.updateFrequencyText,
      updateFrequencyYears: indicator.updateFrequencyYears,
      polarity: indicator.polarity,
      hasGoalBenchmark: indicator.hasGoalBenchmark,
      goalLowerComparison: indicatorGoal.lowerComparison,
      goalLowerValue: indicatorGoal.lowerValue,
      goalUpperComparison: indicatorGoal.upperComparison,
      goalUpperValue: indicatorGoal.upperValue,
      goalPolarity: indicatorGoal.polarity,
      goalPolicyDetail: indicatorGoal.policyDetail,
      ciMethod: ciMethod.name,
      ciConfidenceLevel: indicator.ciConfidenceLevel,
      fingertipsFormatting: indicator.fingertipsFormatting,
      comparatorMethod: comparatorMethod.name,
      dataUpdatedAt: indicator.dataUpdatedAt,
      firstPublishedAt: indicator.firstPublishedAt,
      lastPublishedAt: indicator.lastPublishedAt,
      definition: indicator.definition,
      rationale: indicator.rationale,
      standardMethodUsed: indicator.standardMethodUsed,
      methodology: indicator.methodology,
      numeratorDefinition: indicator.numeratorDefinition,
      numeratorDisclosureControl: indicator.numeratorDisclosureControlDetail,
      denominatorDefinition: indicator.denominatorDefinition,
      denominatorDisclosureControl: indicator.denominatorDisclosureControlDetail,
      caveats: indicator.caveatsDetail,
      notes: indicator.otherNotesDetail,
      dataSourceName: dataSource.name,
      dataSourceUrl: dataSource.url,
      areaTypes: sql<IndicatorAreaType[]>`(
        SELECT coalesce(json_agg(json_build_object(
          'name', ${availableData.areaTypeName}, 'areaCount', ${availableData.areaCount}
        ) ORDER BY ${availableData.areaTypeName}), '[]')
        FROM ${availableData}
        WHERE ${availableData.indicatorId} = ${indicator.id}
      )`,
      // Read in this statement, rather than in one of its own, so the page costs no more queries.
      publishedGroupings: sql<PublishedGrouping[]>`(
        SELECT coalesce(json_agg(json_build_object(
          'sex', sex.name, 'age', coalesce(age.name, 'All ages'),
          'yearRange', g.year_range, 'periodKind', g.period_kind
        ) ORDER BY age.sort_order NULLS FIRST, age.name NULLS FIRST, sex.sort_order, g.year_range, g.period_kind), '[]')
        FROM ${indicatorGrouping} g
        LEFT JOIN ${dimensionValue} sex ON sex.id = g.sex_id
        LEFT JOIN ${dimensionValue} age ON age.id = g.age_id
        WHERE g.indicator_id = ${indicator.id}
      )`,
      updateSummaries: sql<{ publishedAt: string; summary: string }[]>`(
        SELECT coalesce(
          json_agg(
            json_build_object('publishedAt', ${indicatorUpdateSummary.publishedAt}, 'summary', ${indicatorUpdateSummary.updateSummary})
            ORDER BY ${indicatorUpdateSummary.publishedAt} DESC
          ),
          '[]'
        )
        FROM ${indicatorUpdateSummary}
        WHERE ${indicatorUpdateSummary.indicatorId} = ${indicator.id}
      )`,
      dataValues: sql<
        { position: number; definition: string | null; disclosureControl: string | null }[]
      >`(
        SELECT coalesce(
          json_agg(
            json_build_object('position', ${indicatorDataValue.position}, 'definition', ${indicatorDataValue.definition}, 'disclosureControl', ${indicatorDataValue.disclosureControlDetail})
            ORDER BY ${indicatorDataValue.position}
          ),
          '[]'
        )
        FROM ${indicatorDataValue}
        WHERE ${indicatorDataValue.indicatorId} = ${indicator.id}
      )`,
      researchLinks: sql<IndicatorResearchLink[]>`(
        SELECT coalesce(
          json_agg(
            json_build_object('url', ${indicatorResearchLink.url}, 'linkText', ${indicatorResearchLink.linkText}, 'publishedAt', ${indicatorResearchLink.publishedAt})
            ORDER BY ${indicatorResearchLink.position}
          ),
          '[]'
        )
        FROM ${indicatorResearchLink}
        WHERE ${indicatorResearchLink.indicatorId} = ${indicator.id}
      )`,
    })
    .from(indicator)
    .leftJoin(valueType, eq(indicator.valueTypeId, valueType.id))
    .leftJoin(ciMethod, eq(indicator.ciMethodId, ciMethod.id))
    .leftJoin(comparatorMethod, eq(indicator.comparatorMethodId, comparatorMethod.id))
    .leftJoin(dataSource, eq(indicator.dataSourceId, dataSource.id))
    .leftJoin(
      indicatorGoal,
      and(eq(indicatorGoal.indicatorId, indicator.id), eq(indicatorGoal.position, 0)),
    )
    .where(inArray(indicator.id, indicatorIds));

  const [topics, classifications, sources] = await Promise.all([
    listTopicsForIndicators(db, views, indicatorIds),
    listClassificationsForIndicators(db, views, indicatorIds),
    db
      .select({
        indicatorId: indicatorSource.indicatorId,
        part: indicatorSource.part,
        dataValuePosition: indicatorSource.dataValuePosition,
        provider: dataProvider.name,
        source: dataProviderSource.name,
      })
      .from(indicatorSource)
      .innerJoin(dataProvider, eq(dataProvider.id, indicatorSource.providerId))
      .leftJoin(dataProviderSource, eq(dataProviderSource.id, indicatorSource.sourceId))
      .where(inArray(indicatorSource.indicatorId, indicatorIds))
      .orderBy(asc(indicatorSource.position)),
  ]);
  return new Map(
    rows.map((row): [string, FoundIndicatorDetail] => {
      const sourcesOf = (part: IndicatorSourcePart, dataValuePosition: number | null = null) =>
        sources
          .filter(
            (entry) =>
              entry.indicatorId === row.id &&
              entry.part === part &&
              entry.dataValuePosition === dataValuePosition,
          )
          .map(({ provider, source }) => ({ provider, source }));

      return [
        row.id,
        {
          goal:
            row.hasGoalBenchmark === true &&
            row.goalLowerComparison !== null &&
            row.goalLowerValue !== null &&
            row.goalPolarity !== null
              ? {
                  lower: row.goalLowerValue,
                  lowerComparison: row.goalLowerComparison,
                  upper: row.goalUpperValue,
                  upperComparison: row.goalUpperComparison,
                  polarity: row.goalPolarity,
                  policyDetail: row.goalPolicyDetail,
                }
              : null,
          shortId: row.shortId,
          slug: row.slug,
          name: row.name,
          valueType: row.valueType,
          valueMeasure: row.valueMeasure,
          unit: valuesUnit(row),
          yearType: shownYearType(row),
          timePeriods: timePeriodsText(row),
          rollingFrequency: row.rollingFrequency,
          valuesCumulative: row.valuesCumulative,
          updateFrequency: row.updateFrequency,
          updateFrequencyReason: row.updateFrequencyReason,
          updateFrequencyText: row.updateFrequencyText,
          updateFrequencyYears: row.updateFrequencyYears,
          polarity: row.polarity,
          ciMethod: row.ciMethod,
          ciConfidenceLevel: row.ciConfidenceLevel,
          fingertipsFormatting: row.fingertipsFormatting,
          comparatorMethod: row.comparatorMethod,
          dataUpdatedAt: row.dataUpdatedAt?.toISOString() ?? null,
          firstPublishedAt: row.firstPublishedAt.toISOString(),
          lastPublishedAt: row.lastPublishedAt.toISOString(),
          definition: row.definition,
          rationale: row.rationale,
          methodology: methodologyShown(row),
          numeratorDefinition: row.numeratorDefinition,
          numeratorDisclosureControl: row.numeratorDisclosureControl,
          denominatorDefinition: row.denominatorDefinition,
          denominatorDisclosureControl: row.denominatorDisclosureControl,
          caveats: row.caveats,
          notes: row.notes,
          dataSource:
            row.dataSourceName === null
              ? null
              : { name: row.dataSourceName, url: row.dataSourceUrl },
          numeratorSources: sourcesOf('numerator'),
          denominatorSources: sourcesOf('denominator'),
          dataValues: row.dataValues.map(({ position, definition, disclosureControl }) => ({
            sources: sourcesOf('data-value', position),
            definition,
            disclosureControl,
          })),
          publishedGroupings: row.publishedGroupings,
          areaTypes: row.areaTypes,
          topics: topics.get(row.id) ?? [],
          classifications: classifications.get(row.id) ?? [],
          updateSummaries: row.updateSummaries.map(({ publishedAt, summary }) => ({
            publishedAt: new Date(publishedAt).toISOString(),
            summary,
          })),
          researchLinks: row.researchLinks.map(({ url, linkText, publishedAt }) => ({
            url,
            linkText,
            publishedAt: new Date(publishedAt).toISOString(),
          })),
          unanswered: unansweredQuestions(row),
        },
      ];
    }),
  );
}

/**
 * How the indicator was calculated, as the indicator page and its metadata show it. A version
 * that used its value type's standard method shows that method's description as it is now in
 * `@fphd/utils/standard-methods`, and any other shows the publisher's own methodology.
 */
export function methodologyShown(row: {
  valueTypeId: string | null;
  standardMethodUsed: boolean | null;
  methodology: string | null;
}): string | null {
  if (row.standardMethodUsed !== true || row.valueTypeId === null) return row.methodology;
  return standardCalculationMethodOf(row.valueTypeId);
}

/**
 * The questions a version leaves unanswered. The unit is worked out from the answers about the
 * counts and values, which follow the value type, so it is answered once the value type is.
 */
function unansweredQuestions(row: {
  valueType: string | null;
  polarity: Polarity | null;
  updateFrequency: UpdateFrequency | null;
  timePeriods: readonly string[] | null;
}): IndicatorQuestion[] {
  const answered: Record<IndicatorQuestion, boolean> = {
    valueType: row.valueType !== null,
    unit: row.valueType !== null,
    polarity: row.polarity !== null,
    updateFrequency: row.updateFrequency !== null,
    timePeriods: row.timePeriods !== null,
  };
  return INDICATOR_QUESTIONS.filter((question) => !answered[question]);
}

export interface ObservationRangePeriod {
  fromDate: string;
  toDate: string;
  /** The segment's dimension values joined by '|' in dimension-type order, '' for the
   *  fully-aggregate series — the same shape a client derives from an observation. */
  segment: string;
  min: number;
  max: number;
  p25: number | null;
  p75: number | null;
  quintileCutoffs: number[] | null;
}

/** The precomputed per-period range for each least-disaggregated segment at a display level. */
export async function getObservationRange(
  db: DatabaseReader,
  views: ViewSet,
  indicatorId: string,
  displayGroup: string,
): Promise<ObservationRangePeriod[]> {
  const { observationRange } = views;
  return db
    .select({
      fromDate: observationRange.fromDate,
      toDate: observationRange.toDate,
      segment: observationRange.segment,
      min: observationRange.min,
      max: observationRange.max,
      p25: observationRange.p25,
      p75: observationRange.p75,
      quintileCutoffs: observationRange.quintileCutoffs,
    })
    .from(observationRange)
    .where(
      and(
        eq(observationRange.indicatorId, indicatorId),
        eq(observationRange.displayGroup, displayGroup),
      ),
    )
    .orderBy(asc(observationRange.fromDate), asc(observationRange.toDate));
}

export async function getObservationRangeByCategory(
  db: DatabaseReader,
  views: ViewSet,
  indicatorId: string,
  dimensionValueId: string,
): Promise<ObservationRangePeriod[]> {
  const { areaCategory, observation } = views;
  const cumulativePeriods = cumulativePeriodsFor(
    db,
    observation,
    eq(observation.indicatorId, indicatorId),
  );
  const points = db.$with('category_range_observations').as(
    db
      .select({
        fromDate: observation.fromDate,
        toDate: observation.toDate,
        value: observation.value,
        dimensionKey: observation.dimensionKey,
      })
      .from(observation)
      .leftJoin(
        cumulativePeriods,
        and(
          eq(cumulativePeriods.indicatorId, observation.indicatorId),
          eq(cumulativePeriods.dimensionKey, observation.dimensionKey),
        ),
      )
      .innerJoin(
        areaCategory,
        and(
          eq(areaCategory.areaId, observation.areaId),
          eq(areaCategory.dimensionValueId, dimensionValueId),
        ),
      )
      .where(
        and(
          eq(observation.indicatorId, indicatorId),
          isNotNull(observation.value),
          or(
            isNull(cumulativePeriods.periodType),
            eq(observation.periodType, cumulativePeriods.periodType),
          ),
        ),
      ),
  );
  const segments = segmentsByKeySql(
    db.selectDistinct({ dimensionKey: points.dimensionKey }).from(points),
    views,
  );
  const segment = sql<string>`${segments} ->> ${points.dimensionKey}`.as('segment');
  return db
    .with(cumulativePeriods, points)
    .select({
      fromDate: points.fromDate,
      toDate: points.toDate,
      segment,
      ...observationRangeSql(points.value),
    })
    .from(points)
    .groupBy(points.fromDate, points.toDate, segment)
    .orderBy(asc(points.fromDate), asc(points.toDate), asc(segment));
}

export async function getObservationRangeByTier(
  db: DatabaseReader,
  views: ViewSet,
  indicatorId: string,
  tier: 'upper' | 'lower',
  parentCode?: string,
): Promise<ObservationRangePeriod[]> {
  const { area, areaRelationship, observation } = views;
  const parent = db.select().from(area).as('parent');
  const councils = db
    .select({ id: area.id })
    .from(area)
    .where(
      and(
        eq(area.isCurrent, true),
        // The code range lets Postgres read only these councils from the index on area codes,
        // where the pattern alone means reading every area.
        gte(area.code, 'E06'),
        lt(area.code, tier === 'upper' ? 'E11' : 'E10'),
        sql`${area.code} ~ ${tier === 'upper' ? '^E(06|08|09|10)[0-9]{6}$' : '^E(06|07|08|09)[0-9]{6}$'}`,
        parentCode === undefined
          ? undefined
          : exists(
              db
                .select({ id: areaRelationship.id })
                .from(areaRelationship)
                .innerJoin(parent, eq(areaRelationship.parentAreaId, parent.id))
                .where(
                  and(
                    eq(areaRelationship.childAreaId, area.id),
                    eq(parent.code, parentCode),
                    eq(parent.isCurrent, true),
                    isNull(areaRelationship.validTo),
                  ),
                ),
            ),
      ),
    );
  const cumulativePeriods = cumulativePeriodsFor(
    db,
    observation,
    eq(observation.indicatorId, indicatorId),
  );
  const points = db.$with('tier_range_observations').as(
    db
      .select({
        fromDate: observation.fromDate,
        toDate: observation.toDate,
        value: observation.value,
        dimensionKey: observation.dimensionKey,
      })
      .from(observation)
      .leftJoin(
        cumulativePeriods,
        and(
          eq(cumulativePeriods.indicatorId, observation.indicatorId),
          eq(cumulativePeriods.dimensionKey, observation.dimensionKey),
        ),
      )
      .where(
        and(
          eq(observation.indicatorId, indicatorId),
          // An array of ids, so Postgres reads the indicator and area index once per council
          // and never scans all of a large indicator's observations to find the councils' rows.
          sql`${observation.areaId} = any(array(${councils}))`,
          or(
            isNull(cumulativePeriods.periodType),
            eq(observation.periodType, cumulativePeriods.periodType),
          ),
          isNotNull(observation.value),
        ),
      ),
  );
  const segments = segmentsByKeySql(
    db.selectDistinct({ dimensionKey: points.dimensionKey }).from(points),
    views,
  );
  const segment = sql<string>`${segments} ->> ${points.dimensionKey}`.as('segment');
  return db
    .with(cumulativePeriods, points)
    .select({
      fromDate: points.fromDate,
      toDate: points.toDate,
      segment,
      ...observationRangeSql(points.value),
    })
    .from(points)
    .groupBy(points.fromDate, points.toDate, segment)
    .orderBy(asc(points.fromDate), asc(points.toDate), asc(segment));
}

export async function searchIndicators(
  db: DatabaseReader,
  views: ViewSet,
  filters: IndicatorSearchFilters,
): Promise<IndicatorSearchResult> {
  const {
    area,
    areaType,
    availableData,
    classification,
    dataSource,
    indicator,
    indicatorClassification,
    indicatorSubtopic,
    indicatorTopic,
    observation,
    observationSeries,
    observationSeriesBatch,
    subtopic,
    topic,
    valueType,
  } = views;
  const classificationExists = (dimension: string, slugs: string[]) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(indicatorClassification)
        .innerJoin(
          classification,
          and(
            eq(indicatorClassification.classificationId, classification.id),
            eq(classification.dimension, dimension),
            inArray(classification.slug, slugs),
          ),
        )
        .where(eq(indicatorClassification.indicatorId, indicator.id)),
    );

  // The view is the published surface, so a search starts unfiltered.
  const conditions: SQL[] = [];

  const query = filters.query.trim();
  const identifierMatch = exactIdentifierMatch(db, views, query);
  const topicQueryMatch = (term: string) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(indicatorTopic)
        .innerJoin(topic, eq(indicatorTopic.topicId, topic.id))
        .where(
          and(
            eq(indicatorTopic.indicatorId, indicator.id),
            or(ilike(topic.title, `%${term}%`), ilike(topic.slug, `%${term}%`)),
          ),
        ),
    );
  const classificationQueryMatch = (term: string) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(indicatorClassification)
        .innerJoin(classification, eq(indicatorClassification.classificationId, classification.id))
        .where(
          and(
            eq(indicatorClassification.indicatorId, indicator.id),
            or(ilike(classification.name, `%${term}%`), ilike(classification.slug, `%${term}%`)),
          ),
        ),
    );

  if (query) {
    const termMatches = escapedSearchTerms(query).map(
      (term) =>
        or(
          ilike(indicator.name, `%${term}%`),
          topicQueryMatch(term),
          classificationQueryMatch(term),
        ) ?? sql<boolean>`false`,
    );
    conditions.push(or(identifierMatch, and(...termMatches)) ?? sql<boolean>`false`);
  }

  if (filters.topics.length > 0) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(indicatorTopic)
          .innerJoin(
            topic,
            and(eq(indicatorTopic.topicId, topic.id), inArray(topic.slug, filters.topics)),
          )
          .where(eq(indicatorTopic.indicatorId, indicator.id)),
      ),
    );
  }

  if (filters.subtopics?.length) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(indicatorSubtopic)
          .innerJoin(subtopic, eq(indicatorSubtopic.subtopicId, subtopic.id))
          .innerJoin(topic, eq(subtopic.topicId, topic.id))
          .where(
            and(
              eq(indicatorSubtopic.indicatorId, indicator.id),
              inArray(subtopic.slug, filters.subtopics),
              filters.topics.length > 0 ? inArray(topic.slug, filters.topics) : undefined,
            ),
          ),
      ),
    );
  }

  if (filters.indicatorTypes.length > 0) {
    conditions.push(classificationExists('indicator_type', filters.indicatorTypes));
  }
  if (filters.lifeStages.length > 0) {
    conditions.push(classificationExists('life_stage', filters.lifeStages));
  }
  if (filters.frameworks.length > 0) {
    conditions.push(classificationExists('framework', filters.frameworks));
  }
  if (filters.populations.length > 0) {
    conditions.push(classificationExists('population', filters.populations));
  }
  if (filters.inequalities.length > 0) {
    conditions.push(classificationExists('inequality', filters.inequalities));
  }

  if (filters.displayGroups.length > 0) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(availableData)
          .innerJoin(
            areaType,
            and(
              eq(availableData.areaTypeId, areaType.id),
              inArray(areaType.displayGroup, filters.displayGroups),
            ),
          )
          .where(eq(availableData.indicatorId, indicator.id)),
      ),
    );
  }

  for (const code of filters.areaCodes) {
    // A bounded scalar lookup keeps the probe on each candidate indicator's area index.
    const usablePoint = db
      .select({ id: observation.id })
      .from(observation)
      .innerJoin(area, eq(observation.areaId, area.id))
      .where(
        and(
          eq(observation.indicatorId, indicator.id),
          eq(area.code, code),
          isNotNull(observation.value),
        ),
      )
      .limit(1);
    conditions.push(isNotNull(sql`(${usablePoint})`));
  }

  if (filters.sources.length > 0) {
    conditions.push(
      inArray(
        indicator.dataSourceId,
        db
          .select({ id: dataSource.id })
          .from(dataSource)
          .where(inArray(dataSource.name, filters.sources)),
      ),
    );
  }

  if (filters.valueTypes.length > 0) {
    conditions.push(
      inArray(
        indicator.valueTypeId,
        db
          .select({ id: valueType.id })
          .from(valueType)
          .where(inArray(valueType.name, filters.valueTypes)),
      ),
    );
  }

  if (filters.yearTypes.length > 0) {
    const shown = shownYearTypeSql(indicator);
    conditions.push(
      or(
        ...filters.yearTypes
          .flatMap(yearTypeValuesLabelled)
          .map(({ yearType, yearEnd }) =>
            yearEnd === null
              ? sql<boolean>`${shown.yearType} = ${yearType}`
              : sql<boolean>`${shown.yearType} = ${yearType} AND ${shown.yearEndDay} = ${yearEnd.day} AND ${shown.yearEndMonth} = ${yearEnd.month}`,
          ),
      ) ?? sql<boolean>`false`,
    );
  }

  if (filters.updatedWithinMonths) {
    conditions.push(
      sql`${indicator.dataUpdatedAt} >= current_timestamp - (${filters.updatedWithinMonths} * interval '1 month')`,
    );
  }
  for (const year of [filters.dataFromYear, filters.dataToYear]) {
    if (!year) continue;
    const covered = and(
      eq(observation.indicatorId, indicator.id),
      sql`${observation.fromDate} <= ${`${year}-12-31`}::date`,
      sql`${observation.toDate} >= ${`${year}-01-01`}::date`,
    );
    if (filters.areaCodes.length === 0)
      conditions.push(exists(db.select({ one: sql`1` }).from(observation).where(covered)));
    for (const code of filters.areaCodes)
      conditions.push(
        exists(
          db
            .select({ one: sql`1` })
            .from(observation)
            .innerJoin(area, eq(observation.areaId, area.id))
            .where(and(covered, eq(area.code, code), isNotNull(observation.value))),
        ),
      );
  }
  const where = and(...conditions);

  const firstTopicTitle = db
    .select({ t: min(topic.title) })
    .from(indicatorTopic)
    .innerJoin(topic, eq(indicatorTopic.topicId, topic.id))
    .where(eq(indicatorTopic.indicatorId, indicator.id));

  const firstSubtopicTitle = db
    .select({ title: min(subtopic.title) })
    .from(indicatorSubtopic)
    .innerJoin(subtopic, eq(indicatorSubtopic.subtopicId, subtopic.id))
    .innerJoin(topic, eq(indicatorSubtopic.topicId, topic.id))
    .where(
      and(
        eq(indicatorSubtopic.indicatorId, indicator.id),
        filters.topics.length === 1 ? eq(topic.slug, filters.topics[0] as string) : undefined,
      ),
    );

  const escapedQuery = escapeLike(query);
  const relevance = sql`case when ${identifierMatch} then 0 when lower(${indicator.name}) = lower(${query}) then 1 when ${indicator.name} ilike ${`${escapedQuery}%`} then 2 when ${indicator.name} ilike ${`%${escapedQuery}%`} then 3 else 4 end`;
  const countQuery = db
    .select({ total: countDistinct(indicator.id) })
    .from(indicator)
    .where(where);
  // Worked out at publication and kept on the batch row.
  const latestPeriod = filters.sortAreaCode
    ? db
        .select({ date: max(observation.toDate) })
        .from(observationSeries)
        .innerJoin(area, eq(observationSeries.areaId, area.id))
        .innerJoin(
          observation,
          sql`${observation.id} = ${observationSeries.recentObservationIds}[1]`,
        )
        .where(
          and(
            eq(observationSeries.indicatorId, indicator.id),
            eq(area.code, filters.sortAreaCode),
            // Only the rows the table shows: a breakdown can have newer figures than its total.
            sql`exists (select 1 from jsonb_array_elements(${observationSeries.variants}) v
              where v ->> 'sex' = ${observationSeries.sex}
                and v ->> 'periodType' = ${observationSeries.periodType})`,
          ),
        )
    : db
        .select({ date: observationSeriesBatch.latestPeriod })
        .from(observationSeriesBatch)
        .where(eq(observationSeriesBatch.indicatorId, indicator.id));
  const order =
    filters.sort === 'name-desc'
      ? [desc(indicator.name), asc(indicator.shortId)]
      : filters.sort === 'name-asc'
        ? [asc(indicator.name), asc(indicator.shortId)]
        : filters.sort === 'subtopic-asc'
          ? [
              sql`(${firstSubtopicTitle}) asc nulls last`,
              asc(indicator.name),
              asc(indicator.shortId),
            ]
          : filters.sort === 'subtopic-desc'
            ? [
                sql`(${firstSubtopicTitle}) desc nulls last`,
                asc(indicator.name),
                asc(indicator.shortId),
              ]
            : filters.sort === 'period-desc'
              ? [
                  sql`(${latestPeriod}) desc nulls last`,
                  asc(indicator.name),
                  asc(indicator.shortId),
                ]
              : filters.sort === 'recently-updated'
                ? [
                    sql`${indicator.dataUpdatedAt} desc nulls last`,
                    asc(indicator.name),
                    asc(indicator.shortId),
                  ]
                : query
                  ? [
                      relevance,
                      sql`position(lower(${query}) in lower(${indicator.name}))`,
                      asc(indicator.name),
                      asc(indicator.shortId),
                    ]
                  : [
                      sql`(${firstTopicTitle}) nulls last`,
                      asc(indicator.name),
                      asc(indicator.shortId),
                    ];
  // England's first series variant is the indicator's first row on the topic Data tab. Its
  // observation_series row already holds the headline segment the tab shows, and the published
  // batch has one row per area, sex and period type. A correlated subquery keeps the lookup inside
  // the row statement, and Postgres runs it only for the rows a page returns.
  const englandArea = db
    .select({ id: area.id })
    .from(area)
    .where(eq(area.code, ENGLAND_AREA_CODE))
    .limit(1);
  const latestEnglandPeriod = db
    .select({
      period: sql`json_build_object('fromDate', ${observation.fromDate}, 'toDate', ${observation.toDate})`,
    })
    .from(observationSeries)
    .innerJoin(observation, eq(observation.id, observationSeries.latestObservationId))
    .where(
      and(
        eq(observationSeries.indicatorId, indicator.id),
        eq(observationSeries.areaId, sql`(${englandArea})`),
        sql`${observationSeries.sex} = ${observationSeries.variants} -> 0 ->> 'sex'`,
        sql`${observationSeries.periodType} = ${observationSeries.variants} -> 0 ->> 'periodType'`,
      ),
    )
    .orderBy(desc(observation.toDate), asc(observation.id))
    .limit(1);
  const trendSort = filters.sort?.startsWith('trend-') ?? false;
  const rowQuery = (page = 1) => {
    const query = db
      .select({
        id: indicator.id,
        shortId: indicator.shortId,
        slug: indicator.slug,
        name: indicator.name,
        polarity: indicator.polarity,
        ...shownYearTypeColumns(indicator),
        dataUpdatedAt: indicator.dataUpdatedAt,
        latestPeriod: sql<Period | null>`(${latestEnglandPeriod})`,
      })
      .from(indicator);
    const selected = query.where(where).orderBy(...order);
    return trendSort ? selected : selected.limit(filters.limit).offset((page - 1) * filters.limit);
  };
  const countResult = filters.page === undefined ? undefined : await countQuery;
  const page =
    filters.page === undefined
      ? undefined
      : Math.min(
          filters.page,
          Math.max(1, Math.ceil((countResult?.[0]?.total ?? 0) / filters.limit)),
        );
  const [counts, matches] = await Promise.all([countResult ?? countQuery, rowQuery(page)]);
  let rows = matches;
  if (trendSort) {
    const directions = await indicatorTrendDirections(
      db,
      views,
      matches.map(({ id }) => id),
      filters.sortAreaCode,
    );
    const rank = (row: (typeof matches)[number]) => {
      const direction = directions.get(row.id);
      if (direction == null) return 3;
      if (direction === 'right') return 1;
      if (filters.sort === 'trend-better' || filters.sort === 'trend-worse') {
        if (row.polarity !== 'higher-is-better' && row.polarity !== 'lower-is-better') return 3;
        const better = (direction === 'up') === (row.polarity === 'higher-is-better');
        return better === (filters.sort === 'trend-better') ? 0 : 2;
      }
      return (direction === 'up') === (filters.sort === 'trend-desc') ? 0 : 2;
    };
    rows = [...matches]
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.shortId - b.shortId)
      .slice(((page ?? 1) - 1) * filters.limit, (page ?? 1) * filters.limit);
  }

  const total = counts[0]?.total ?? 0;
  const pagination = page === undefined ? {} : { page };

  if (rows.length === 0) {
    return { total, limit: filters.limit, indicators: [], ...pagination };
  }

  const ids = rows.map((r) => r.id);

  const [topicRows, classificationRows] = await Promise.all([
    db
      .select({
        indicatorId: indicatorTopic.indicatorId,
        slug: topic.slug,
        title: topic.title,
      })
      .from(indicatorTopic)
      .innerJoin(topic, eq(indicatorTopic.topicId, topic.id))
      .where(inArray(indicatorTopic.indicatorId, ids))
      .orderBy(asc(topic.title)),
    db
      .select({
        indicatorId: indicatorClassification.indicatorId,
        dimension: classification.dimension,
        slug: classification.slug,
        name: classification.name,
      })
      .from(indicatorClassification)
      .innerJoin(classification, eq(indicatorClassification.classificationId, classification.id))
      .where(inArray(indicatorClassification.indicatorId, ids))
      .orderBy(asc(classification.dimension), asc(classification.name)),
  ]);

  const topicsByIndicator = new Map<string, { slug: string; title: string }[]>();
  for (const { indicatorId, slug, title } of topicRows) {
    const existing = topicsByIndicator.get(indicatorId);
    if (existing) {
      existing.push({ slug, title });
    } else {
      topicsByIndicator.set(indicatorId, [{ slug, title }]);
    }
  }

  const classificationsByIndicator = new Map<
    string,
    { dimension: string; slug: string; name: string }[]
  >();
  for (const { indicatorId, dimension, slug, name } of classificationRows) {
    const existing = classificationsByIndicator.get(indicatorId);
    if (existing) {
      existing.push({ dimension, slug, name });
    } else {
      classificationsByIndicator.set(indicatorId, [{ dimension, slug, name }]);
    }
  }

  return {
    total,
    limit: filters.limit,
    ...pagination,
    indicators: rows.map((r) => ({
      shortId: r.shortId,
      slug: r.slug,
      name: r.name,
      topics: topicsByIndicator.get(r.id) ?? [],
      classifications: classificationsByIndicator.get(r.id) ?? [],
      latestPeriod: r.latestPeriod,
      yearType: shownYearType(r),
      dataUpdatedAt: r.dataUpdatedAt?.toISOString() ?? null,
    })),
  };
}

/** The answers about a published indicator's time periods, as the views hold them. */
function timePeriodColumns(indicator: ViewSet['indicator']) {
  return {
    timePeriods: indicator.timePeriods,
    multipleYearsCount: indicator.multipleYearsCount,
    dateRangeStartDay: indicator.dateRangeStartDay,
    dateRangeStartMonth: indicator.dateRangeStartMonth,
    dateRangeEndDay: indicator.dateRangeEndDay,
    dateRangeEndMonth: indicator.dateRangeEndMonth,
    ...shownYearTypeColumns(indicator),
  };
}

/** The answers `shownYearType` reads the year type the public sees from. */
function shownYearTypeColumns(indicator: ViewSet['indicator']) {
  return {
    yearType: indicator.yearType,
    yearEndDay: indicator.yearEndDay,
    yearEndMonth: indicator.yearEndMonth,
    multipleYearsYearType: indicator.multipleYearsYearType,
    multipleYearsEndDay: indicator.multipleYearsEndDay,
    multipleYearsEndMonth: indicator.multipleYearsEndMonth,
    periodsRolling: indicator.periodsRolling,
    rollingFrequency: indicator.rollingFrequency,
  };
}

/**
 * The year type the public reads a published indicator's periods by, and its end date, as SQL
 * that a search filters on. It follows `shownYearType`: rolling where the time periods roll on by
 * the quarter or the month, otherwise the single years' year type, or else that of the periods of
 * more than 1 year.
 */
function shownYearTypeSql(indicator: ViewSet['indicator']) {
  const ofSingleYears = sql`${indicator.yearType} IS NOT NULL`;
  return {
    yearType: sql`CASE WHEN ${indicator.periodsRolling} IS TRUE AND ${indicator.rollingFrequency} <> 'years' THEN 'rolling' WHEN ${ofSingleYears} THEN ${indicator.yearType} ELSE ${indicator.multipleYearsYearType} END`,
    yearEndDay: sql`CASE WHEN ${ofSingleYears} THEN ${indicator.yearEndDay} ELSE ${indicator.multipleYearsEndDay} END`,
    yearEndMonth: sql`CASE WHEN ${ofSingleYears} THEN ${indicator.yearEndMonth} ELSE ${indicator.multipleYearsEndMonth} END`,
  };
}

/** The labels of the year types published indicators have, for the search filter to offer. */
async function listPublishedYearTypeLabels(
  db: DatabaseReader,
  views: ViewSet,
  inTopics?: SQL,
): Promise<string[]> {
  const { indicator } = views;
  const rows = await db
    .selectDistinct(shownYearTypeColumns(indicator))
    .from(indicator)
    .where(inTopics);

  const labels = rows.flatMap((row) => {
    const shown = shownYearType(row);
    return shown === null ? [] : [shown.label];
  });
  return [...new Set(labels)].sort((a, b) => a.localeCompare(b));
}

/**
 * The filter values published indicators carry. Given topic or framework slugs, or an area with
 * figures, only their indicators count, so each page offers just the values its own have.
 */
export async function listIndicatorFacets(
  db: DatabaseReader,
  views: ViewSet,
  topicSlugs: string[] = [],
  frameworkSlugs: string[] = [],
  areaCode?: string,
): Promise<IndicatorFacets> {
  const {
    area,
    classification,
    dataSource,
    indicator,
    indicatorClassification,
    indicatorTopic,
    observation,
    topic,
    valueType,
  } = views;
  const inTopics = topicSlugs.length
    ? exists(
        db
          .select({ one: sql`1` })
          .from(indicatorTopic)
          .innerJoin(
            topic,
            and(eq(indicatorTopic.topicId, topic.id), inArray(topic.slug, topicSlugs)),
          )
          .where(eq(indicatorTopic.indicatorId, indicator.id)),
      )
    : undefined;
  const inScope = and(
    inTopics,
    frameworkSlugs.length
      ? exists(
          db
            .select({ one: sql`1` })
            .from(indicatorClassification)
            .innerJoin(
              classification,
              eq(indicatorClassification.classificationId, classification.id),
            )
            .where(
              and(
                eq(indicatorClassification.indicatorId, indicator.id),
                eq(classification.dimension, 'framework'),
                inArray(classification.slug, frameworkSlugs),
              ),
            ),
        )
      : undefined,
    areaCode
      ? exists(
          db
            .select({ one: sql`1` })
            .from(observation)
            .innerJoin(area, eq(observation.areaId, area.id))
            .where(
              and(
                eq(observation.indicatorId, indicator.id),
                eq(area.code, areaCode),
                isNotNull(observation.value),
              ),
            ),
        )
      : undefined,
  );
  const publishedIds = db.select({ id: indicator.id }).from(indicator).where(inScope);

  const [topics, classifications, sources, valueTypes, yearTypes] = await Promise.all([
    db
      .selectDistinct({ slug: topic.slug, title: topic.title })
      .from(topic)
      .innerJoin(indicatorTopic, eq(indicatorTopic.topicId, topic.id))
      .where(inArray(indicatorTopic.indicatorId, publishedIds))
      .orderBy(asc(topic.title)),
    db
      .selectDistinct({
        dimension: classification.dimension,
        slug: classification.slug,
        name: classification.name,
      })
      .from(classification)
      .innerJoin(
        indicatorClassification,
        eq(indicatorClassification.classificationId, classification.id),
      )
      .where(inArray(indicatorClassification.indicatorId, publishedIds))
      .orderBy(asc(classification.dimension), asc(classification.name)),
    db
      .selectDistinct({ name: dataSource.name })
      .from(dataSource)
      .innerJoin(indicator, eq(indicator.dataSourceId, dataSource.id))
      .where(inScope)
      .orderBy(asc(dataSource.name)),
    db
      .selectDistinct({ name: valueType.name })
      .from(valueType)
      .innerJoin(indicator, eq(indicator.valueTypeId, valueType.id))
      .where(inScope)
      .orderBy(asc(valueType.name)),
    listPublishedYearTypeLabels(db, views, inScope),
  ]);

  return {
    topics,
    classifications,
    sources: sources.map((s) => s.name),
    valueTypes: valueTypes.map((v) => v.name),
    yearTypes,
  };
}
