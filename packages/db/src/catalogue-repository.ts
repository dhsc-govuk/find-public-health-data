import type {
  GapObject,
  Measure,
  RateObject,
  RatePer,
  RatioFormat,
} from '@fphd/utils/counts-and-values';
import type { RollingFrequency, TimePeriod, YearType } from '@fphd/utils/period-type';
import type { GoalPolarity } from '@fphd/utils/polarity';
import type { GoalLowerComparison, GoalUpperComparison } from '@fphd/utils/policy-goal';
import type { StandardDimension } from '@fphd/utils/standard-dimension';
import { sql } from 'drizzle-orm';

import type { DatabaseReader } from './client.ts';
import {
  completeIndicatorDetail,
  getIndicatorDetailsByIds,
  type IndicatorDetail,
} from './indicator-repository.ts';
import type { ViewSet } from './schema/index.ts';

/**
 * The publisher's answers about counts, values and time periods, as the published view holds them.
 * The interim detail turns these into words, which the public API leaves to its clients.
 */
type IndicatorAnswers = {
  hasCount: boolean | null;
  countMeasure: Measure | null;
  countMeasureDetail: string | null;
  countIsEstimate: boolean | null;
  ratePer: RatePer | null;
  rateObject: RateObject | null;
  rateObjectDetail: string | null;
  valueSameAsCount: boolean | null;
  valueMeasure: Measure | null;
  valueMeasureDetail: string | null;
  gapObject: GapObject | null;
  gapObjectDetail: string | null;
  ratioFormat: RatioFormat | null;
  timePeriods: TimePeriod[] | null;
  multipleYearsCount: number | null;
  multipleYearsYearType: YearType | null;
  multipleYearsEndDay: number | null;
  multipleYearsEndMonth: number | null;
  yearType: YearType | null;
  yearEndDay: number | null;
  yearEndMonth: number | null;
  dateRangeStartDay: number | null;
  dateRangeStartMonth: number | null;
  dateRangeEndDay: number | null;
  dateRangeEndMonth: number | null;
  rollingFrequency: RollingFrequency | null;
  valuesCumulative: boolean | null;
};

/** One of an indicator's policy goals, in the order the publisher gave them. */
type CatalogueGoal = {
  lowerComparison: GoalLowerComparison;
  lowerValue: number;
  upperComparison: GoalUpperComparison | null;
  upperValue: number | null;
  polarity: GoalPolarity;
  policyDetail: string | null;
};

/** An indicator's metadata with what the public API adds: its data's levels, periods and so on. */
export interface CatalogueEntry {
  detail: IndicatorDetail;
  answers: IndicatorAnswers;
  goals: CatalogueGoal[];
  levels: { slug: string; name: string; areaCount: number }[];
  periods: {
    count: number;
    earliest: { fromDate: string; toDate: string } | null;
    latest: { fromDate: string; toDate: string } | null;
  };
  dimensions: {
    standardDimension: StandardDimension | null;
    typeSlug: string | null;
    valueSlug: string;
  }[];
  notes: { code: string; text: string }[];
}

/**
 * Which indicators: those with these short ids or internal ids, or (neither) every one. Each other
 * field given keeps only the indicators that match any of its values, and an empty list matches
 * none. The groups name what the database stores, so the caller turns public slugs into these.
 */
export type CatalogueSelection = {
  shortIds?: readonly number[];
  ids?: readonly string[];
  /** Data for any of these areas, by code. */
  areaCodes?: readonly string[];
  /** A period ending between two dates. */
  periodsEnding?: { from?: string; to?: string };
  /** Any of these topics, by slug, or subtopics, by their topic's slug and their own. */
  topics?: { topics: readonly string[]; subtopics: readonly { topic: string; subtopic: string }[] };
  /** Any of each dimension's classifications, by stored slug, for every dimension given. */
  classifications?: Readonly<Record<string, readonly string[]>>;
  /** Value types, by name. */
  valueTypes?: readonly string[];
  /** Data sources, by name. */
  sources?: readonly string[];
  /** Data broken down by any of these dimensions, by public slug. */
  breakdowns?: readonly string[];
  /** Data for any of these area levels, by slug. */
  areaLevels?: readonly string[];
  /** Data updated on or after this date. */
  updatedSince?: string;
};

function uuidArray(ids: readonly string[]): string {
  return `{${ids.join(',')}}`;
}

function textArray(values: readonly string[]): string {
  return `{${values.map((value) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')}}`;
}

/** The selected published indicators' ids, in short id order. */
async function selectIndicators(
  db: DatabaseReader,
  views: ViewSet,
  selection: CatalogueSelection,
): Promise<{ id: string; shortId: number }[]> {
  const conditions = [sql`true`];
  if (selection.ids !== undefined) {
    conditions.push(sql`i.id = ANY(${uuidArray(selection.ids)}::uuid[])`);
  } else if (selection.shortIds !== undefined) {
    conditions.push(sql`i.short_id = ANY(${`{${selection.shortIds.join(',')}}`}::int[])`);
  }
  if (selection.areaCodes !== undefined) {
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${views.observation} o
      JOIN published.area a ON a.id = o.area_id
      WHERE o.indicator_id = i.id AND a.code = ANY(${textArray(selection.areaCodes)}::text[])
    )`);
  }
  const { from, to } = selection.periodsEnding ?? {};
  if (from !== undefined || to !== undefined) {
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${views.observation} o
      WHERE o.indicator_id = i.id
        ${from === undefined ? sql`` : sql`AND o.to_date >= ${from}::date`}
        ${to === undefined ? sql`` : sql`AND o.to_date <= ${to}::date`}
    )`);
  }
  if (selection.topics !== undefined) {
    const { topics, subtopics } = selection.topics;
    conditions.push(sql`(
      EXISTS (
        SELECT 1 FROM ${views.indicatorTopic} it
        JOIN ${views.topic} t ON t.id = it.topic_id
        WHERE it.indicator_id = i.id AND t.slug = ANY(${textArray(topics)}::text[])
      ) OR EXISTS (
        SELECT 1 FROM ${views.indicatorTopic} it
        JOIN ${views.topic} t ON t.id = it.topic_id
        JOIN ${views.indicatorSubtopic} isub
          ON isub.indicator_id = it.indicator_id AND isub.topic_id = it.topic_id
        JOIN ${views.subtopic} s ON s.id = isub.subtopic_id
        WHERE it.indicator_id = i.id
          AND (t.slug, s.slug) IN (
            SELECT * FROM unnest(
              ${textArray(subtopics.map(({ topic }) => topic))}::text[],
              ${textArray(subtopics.map(({ subtopic }) => subtopic))}::text[]
            )
          )
      )
    )`);
  }
  for (const [dimension, slugs] of Object.entries(selection.classifications ?? {})) {
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${views.indicatorClassification} ic
      JOIN ${views.classification} c ON c.id = ic.classification_id
      WHERE ic.indicator_id = i.id
        AND c.dimension = ${dimension}
        AND c.slug = ANY(${textArray(slugs)}::text[])
    )`);
  }
  if (selection.valueTypes !== undefined) {
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${views.valueType} vt
      WHERE vt.id = i.value_type_id AND vt.name = ANY(${textArray(selection.valueTypes)}::text[])
    )`);
  }
  if (selection.sources !== undefined) {
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${views.dataSource} ds
      WHERE ds.id = i.data_source_id AND ds.name = ANY(${textArray(selection.sources)}::text[])
    )`);
  }
  if (selection.areaLevels !== undefined) {
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${views.availableData} d
      JOIN published.area_level l ON d.area_type_id = ANY(l.area_type_ids)
      WHERE d.indicator_id = i.id AND l.slug = ANY(${textArray(selection.areaLevels)}::text[])
    )`);
  }
  if (selection.updatedSince !== undefined) {
    conditions.push(
      sql`(i.data_updated_at AT TIME ZONE 'UTC')::date >= ${selection.updatedSince}::date`,
    );
  }
  if (selection.breakdowns !== undefined) {
    conditions.push(sql`EXISTS (
      SELECT 1 FROM ${views.observation} o
      JOIN ${views.observationDimension} od ON od.observation_id = o.id
      JOIN published.dimension_type_public tp ON tp.id = od.dimension_type_id
      JOIN published.dimension_value_public vp ON vp.id = od.dimension_value_id
      WHERE o.indicator_id = i.id
        AND coalesce(tp.standard_dimension, tp.slug) = ANY(${textArray(selection.breakdowns)}::text[])
    )`);
  }
  return [
    ...(await db.execute<{ id: string; shortId: number }>(sql`
      SELECT i.id, i.short_id AS "shortId" FROM ${views.indicator} i
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY i.short_id
    `)),
  ];
}

/** The selected published indicators' short ids, in order. */
export async function findCatalogueShortIds(
  db: DatabaseReader,
  views: ViewSet,
  selection: CatalogueSelection,
): Promise<number[]> {
  return (await selectIndicators(db, views, selection)).map(({ shortId }) => shortId);
}

/**
 * The selected published indicators' metadata, without what the catalogue works out from their
 * data, in short id order.
 */
export async function listCatalogueSummaries(
  db: DatabaseReader,
  views: ViewSet,
  selection: CatalogueSelection = {},
): Promise<IndicatorDetail[]> {
  const ids = (await selectIndicators(db, views, selection)).map(({ id }) => id);
  const details = await getIndicatorDetailsByIds(db, views, ids);
  return ids.flatMap((id) => {
    const found = details.get(id);
    const detail = found && completeIndicatorDetail(found);
    return detail === undefined ? [] : [detail];
  });
}

/**
 * Published indicators with everything the public API's catalogue gives them, in short id order.
 * It runs the same number of statements however many indicators it returns.
 */
export async function listCatalogue(
  db: DatabaseReader,
  views: ViewSet,
  selection: CatalogueSelection = {},
): Promise<CatalogueEntry[]> {
  const ids = (await selectIndicators(db, views, selection)).map(({ id }) => id);
  if (ids.length === 0) return [];
  const idArray = uuidArray(ids);

  const [details, answers, goals, levels, periods, dimensions, notes] = await Promise.all([
    getIndicatorDetailsByIds(db, views, ids),
    db.execute<IndicatorAnswers & { indicatorId: string }>(sql`
      SELECT
        id AS "indicatorId",
        has_count AS "hasCount",
        count_measure AS "countMeasure",
        count_measure_detail AS "countMeasureDetail",
        count_is_estimate AS "countIsEstimate",
        rate_per AS "ratePer",
        rate_object AS "rateObject",
        rate_object_detail AS "rateObjectDetail",
        value_same_as_count AS "valueSameAsCount",
        value_measure AS "valueMeasure",
        value_measure_detail AS "valueMeasureDetail",
        gap_object AS "gapObject",
        gap_object_detail AS "gapObjectDetail",
        ratio_format AS "ratioFormat",
        time_periods AS "timePeriods",
        multiple_years_count AS "multipleYearsCount",
        multiple_years_year_type AS "multipleYearsYearType",
        multiple_years_end_day AS "multipleYearsEndDay",
        multiple_years_end_month AS "multipleYearsEndMonth",
        year_type AS "yearType",
        year_end_day AS "yearEndDay",
        year_end_month AS "yearEndMonth",
        date_range_start_day AS "dateRangeStartDay",
        date_range_start_month AS "dateRangeStartMonth",
        date_range_end_day AS "dateRangeEndDay",
        date_range_end_month AS "dateRangeEndMonth",
        rolling_frequency AS "rollingFrequency",
        values_cumulative AS "valuesCumulative"
      FROM ${views.indicator}
      WHERE id = ANY(${idArray}::uuid[])
    `),
    db.execute<CatalogueGoal & { indicatorId: string }>(sql`
      SELECT
        indicator_id AS "indicatorId",
        lower_comparison AS "lowerComparison",
        lower_value AS "lowerValue",
        upper_comparison AS "upperComparison",
        upper_value AS "upperValue",
        polarity,
        policy_detail AS "policyDetail"
      FROM ${views.indicatorGoal}
      WHERE indicator_id = ANY(${idArray}::uuid[])
      ORDER BY indicator_id, position
    `),
    db.execute<{ indicatorId: string; slug: string; name: string; areaCount: number }>(sql`
      SELECT d.indicator_id AS "indicatorId", l.slug, l.name, sum(d.area_count)::int AS "areaCount"
      FROM ${views.availableData} d
      JOIN published.area_level l ON d.area_type_id = ANY(l.area_type_ids)
      WHERE d.indicator_id = ANY(${idArray}::uuid[])
      GROUP BY d.indicator_id, l.slug, l.name, l.display_order
      ORDER BY l.display_order
    `),
    db.execute<{
      indicatorId: string;
      count: number;
      earliestFrom: string;
      earliestTo: string;
      latestFrom: string;
      latestTo: string;
    }>(sql`
      SELECT
        indicator_id AS "indicatorId",
        count(DISTINCT (from_date, to_date))::int AS count,
        ((array_agg(from_date ORDER BY to_date, from_date))[1])::text AS "earliestFrom",
        ((array_agg(to_date ORDER BY to_date, from_date))[1])::text AS "earliestTo",
        ((array_agg(from_date ORDER BY to_date DESC, from_date DESC))[1])::text AS "latestFrom",
        ((array_agg(to_date ORDER BY to_date DESC, from_date DESC))[1])::text AS "latestTo"
      FROM ${views.observation}
      WHERE indicator_id = ANY(${idArray}::uuid[])
      GROUP BY indicator_id
    `),
    db.execute<{
      indicatorId: string;
      standardDimension: StandardDimension | null;
      typeSlug: string | null;
      valueSlug: string;
    }>(sql`
      SELECT DISTINCT
        o.indicator_id AS "indicatorId",
        tp.standard_dimension AS "standardDimension",
        tp.slug AS "typeSlug",
        vp.slug AS "valueSlug"
      FROM ${views.observation} o
      JOIN ${views.observationDimension} od ON od.observation_id = o.id
      JOIN published.dimension_type_public tp ON tp.id = od.dimension_type_id
      JOIN published.dimension_value_public vp ON vp.id = od.dimension_value_id
      WHERE o.indicator_id = ANY(${idArray}::uuid[])
    `),
    db.execute<{ indicatorId: string; code: string; text: string }>(sql`
      SELECT DISTINCT o.indicator_id AS "indicatorId", np.code, nt.text
      FROM ${views.observation} o
      JOIN ${views.observationNote} n ON n.observation_id = o.id
      JOIN published.note_type nt ON nt.id = n.note_type_id
      JOIN published.note_type_public np ON np.id = nt.id
      WHERE o.indicator_id = ANY(${idArray}::uuid[])
      ORDER BY np.code
    `),
  ]);

  const byIndicator = <T extends { indicatorId: string }>(rows: Iterable<T>) =>
    Map.groupBy([...rows], (row) => row.indicatorId);
  const answersOf = byIndicator(answers);
  const goalsOf = byIndicator(goals);
  const levelsOf = byIndicator(levels);
  const periodsOf = byIndicator(periods);
  const dimensionsOf = byIndicator(dimensions);
  const notesOf = byIndicator(notes);

  return ids.flatMap((id): CatalogueEntry[] => {
    const found = details.get(id);
    const detail = found && completeIndicatorDetail(found);
    const answer = answersOf.get(id)?.[0];
    if (detail === undefined || answer === undefined) return [];
    const { indicatorId: _, ...ownAnswers } = answer;
    const period = periodsOf.get(id)?.[0];
    return [
      {
        detail,
        answers: ownAnswers,
        goals: (goalsOf.get(id) ?? []).map(({ indicatorId: _, ...goal }) => goal),
        levels: (levelsOf.get(id) ?? []).map(({ slug, name, areaCount }) => ({
          slug,
          name,
          areaCount,
        })),
        periods: {
          count: period?.count ?? 0,
          earliest: period ? { fromDate: period.earliestFrom, toDate: period.earliestTo } : null,
          latest: period ? { fromDate: period.latestFrom, toDate: period.latestTo } : null,
        },
        dimensions: (dimensionsOf.get(id) ?? []).map(
          ({ standardDimension, typeSlug, valueSlug }) => ({
            standardDimension,
            typeSlug,
            valueSlug,
          }),
        ),
        notes: (notesOf.get(id) ?? []).map(({ code, text }) => ({ code, text })),
      },
    ];
  });
}
