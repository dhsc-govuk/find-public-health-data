import { ENGLAND_AREA_CODE, OBSERVATION_SERIES_VERSION } from '@fphd/utils/observation-series';
import {
  type TrendDirection,
  type TrendSettings,
  type TrendSummary,
  trendDirection,
} from '@fphd/utils/recent-trend';
import { and, eq, exists, inArray, isNotNull, sql } from 'drizzle-orm';
import type { DatabaseReader } from './client.ts';
import { dimensionKeyOrder, dimensionKeyRank, headlineOrder } from './headline-order.ts';
import {
  observationPeriodSql,
  periodLengthSql,
  trendSummarySql,
} from './observation-series-sql.ts';
import type { ViewSet } from './schema/index.ts';

/** A series' trend summary with the value type and measure that pick Fingertips' test for it. */
interface TrendInput extends TrendSettings {
  summary: TrendSummary;
}

/**
 * What the read models settle for one area: the trend inputs they hold, and every indicator they
 * answer for, including those with no value in the area. Any other indicator is worked out from
 * its observations.
 */
interface CachedTrendInputs {
  inputs: Map<string, TrendInput>;
  answered: Set<string>;
}

const NOTHING_CACHED: CachedTrendInputs = { inputs: new Map(), answered: new Set() };

/**
 * The trend summary of each indicator's headline series in one area, with its value type. The
 * series is chosen once per indicator, in the order `headlineOrder` gives, not per sex and period
 * type as the stored series are. Indicators without a single value for the area, such as those
 * whose values are all suppressed, are left out of the result. The summaries come from the read
 * models built at publication. Working a summary out from the observations reads every area's
 * rows for the indicator, which is too slow for a topic page, so only the indicators the read
 * models don't cover are worked out that way.
 */
async function trendInputs(
  db: DatabaseReader,
  views: ViewSet,
  ids: string[],
  areaCode: string,
): Promise<Map<string, TrendInput>> {
  if (ids.length === 0) return new Map();
  const cached =
    areaCode === ENGLAND_AREA_CODE
      ? await cachedEnglandTrendInputs(db, views, ids)
      : await cachedAreaTrendInputs(db, views, ids, areaCode);
  const missing = ids.filter((id) => !cached.answered.has(id));
  const workedOut = missing.length
    ? await areaTrendInputs(db, views, missing, areaCode)
    : new Map<string, TrendInput>();
  return new Map([...cached.inputs, ...workedOut]);
}

/**
 * England's summaries, cached on each indicator's batch row. An indicator whose England summary is
 * null is left unanswered, so it is worked out from its observations.
 */
async function cachedEnglandTrendInputs(
  db: DatabaseReader,
  views: ViewSet,
  ids: string[],
): Promise<CachedTrendInputs> {
  const { indicator, observationSeriesBatch: batches, valueType } = views;
  const rows = await db
    .select({
      id: batches.indicatorId,
      summary: batches.trend,
      valueType: valueType.name,
      valueMeasure: indicator.valueMeasure,
    })
    .from(batches)
    .innerJoin(indicator, eq(indicator.id, batches.indicatorId))
    .leftJoin(valueType, eq(valueType.id, indicator.valueTypeId))
    .where(and(inArray(batches.indicatorId, ids), eq(batches.version, OBSERVATION_SERIES_VERSION)));
  const inputs = new Map<string, TrendInput>(
    rows.flatMap(({ id, summary, valueType, valueMeasure }) =>
      summary === null ? [] : [[id, { summary, valueType, valueMeasure }] as const],
    ),
  );
  return { inputs, answered: new Set(inputs.keys()) };
}

/**
 * Another area's summaries, from its headline row in `observation_series`: the row for all sexes
 * and period types together, which the read model elects in the same `headlineOrder` as
 * `areaTrendInputs`. Only an indicator whose batch row is at the current version is answered, so a
 * read model awaiting its rebuild falls back to the observations. Whether the area has a value
 * at all is read from the observations, because the value can sit in a series that is not the
 * headline, such as a breakdown when the total is suppressed.
 */
async function cachedAreaTrendInputs(
  db: DatabaseReader,
  views: ViewSet,
  ids: string[],
  areaCode: string,
): Promise<CachedTrendInputs> {
  const {
    area,
    indicator,
    observation,
    observationSeries: series,
    observationSeriesBatch: batches,
    valueType,
  } = views;
  const areas = await db.select({ id: area.id }).from(area).where(eq(area.code, areaCode));
  // The read model is keyed by area row, so a code with several rows is worked out instead.
  const [only] = areas;
  if (areas.length !== 1 || !only) return NOTHING_CACHED;
  const rows = await db
    .select({
      id: batches.indicatorId,
      summary: series.trend,
      valueType: valueType.name,
      valueMeasure: indicator.valueMeasure,
      hasValue: sql<boolean>`${exists(
        db
          .select({ one: sql`1` })
          .from(observation)
          .where(
            and(
              eq(observation.indicatorId, batches.indicatorId),
              eq(observation.areaId, only.id),
              isNotNull(observation.value),
            ),
          ),
      )}`,
    })
    .from(batches)
    .innerJoin(indicator, eq(indicator.id, batches.indicatorId))
    .leftJoin(valueType, eq(valueType.id, indicator.valueTypeId))
    .leftJoin(
      series,
      and(
        eq(series.indicatorId, batches.indicatorId),
        eq(series.areaId, only.id),
        eq(series.sex, ''),
        eq(series.periodType, 'all'),
      ),
    )
    .where(and(inArray(batches.indicatorId, ids), eq(batches.version, OBSERVATION_SERIES_VERSION)));
  // An indicator with a value but no stored summary is left unanswered, to be worked out.
  const settled = rows.filter(({ hasValue, summary }) => !hasValue || summary !== null);
  return {
    inputs: new Map(
      settled.flatMap(({ id, hasValue, summary, valueType, valueMeasure }) =>
        hasValue && summary ? [[id, { summary, valueType, valueMeasure }] as const] : [],
      ),
    ),
    answered: new Set(settled.map(({ id }) => id)),
  };
}

/** The trend summary of each indicator's headline series in one area, as `trendInputs` finds it. */
export async function indicatorTrendSummaries(
  db: DatabaseReader,
  views: ViewSet,
  ids: string[],
  areaCode = ENGLAND_AREA_CODE,
): Promise<Map<string, TrendSummary>> {
  const inputs = await trendInputs(db, views, ids, areaCode);
  return new Map([...inputs].map(([id, { summary }]) => [id, summary] as const));
}

/** The recent trend of each indicator's headline series in one area, by Fingertips' rules. */
export async function indicatorTrendDirections(
  db: DatabaseReader,
  views: ViewSet,
  ids: string[],
  areaCode = ENGLAND_AREA_CODE,
): Promise<Map<string, TrendDirection>> {
  const inputs = await trendInputs(db, views, ids, areaCode);
  return new Map(
    [...inputs].map(
      ([id, { summary, ...settings }]) => [id, trendDirection(summary, settings)] as const,
    ),
  );
}

async function areaTrendInputs(
  db: DatabaseReader,
  views: ViewSet,
  ids: string[],
  areaCode: string,
): Promise<Map<string, TrendInput>> {
  const { area, indicator, observation, valueType } = views;
  const rows = await db.execute<{
    indicator_id: string;
    trend: TrendSummary;
    value_type: string | null;
    value_measure: string | null;
  }>(sql`
    with cumulative_periods as (
      select ${observation.indicatorId} as indicator_id, ${observation.areaId} as area_id,
        ${observation.dimensionKey} as segment,
        max(${observation.periodType}) as period_type
      from ${observation}
      where ${inArray(observation.indicatorId, ids)} and ${observation.periodType} like 'cumulative-quarter-%'
      group by ${observation.indicatorId}, ${observation.areaId}, ${observation.dimensionKey}
    ), points as materialized (
      select ${observation.indicatorId} as indicator_id, ${observation.fromDate} as from_date,
        ${observation.toDate} as to_date, ${observation.value} as value,
        coalesce(${observation.count}, ${observation.numerator}) as count,
        ${observation.denominator} as denominator, ${observation.lowerCi95} as lower_ci_95,
        ${observation.upperCi95} as upper_ci_95, ${observation.dimensionKey} as segment,
        ${observationPeriodSql(observation.fromDate, observation.toDate, observation.periodType)} as period_type
      from ${observation}
      join ${area} on ${area.id} = ${observation.areaId} and ${area.code} = ${areaCode}
      left join cumulative_periods c on c.indicator_id = ${observation.indicatorId}
        and c.area_id = ${observation.areaId}
        and c.segment = ${observation.dimensionKey}
      where ${inArray(observation.indicatorId, ids)}
        and (c.period_type is null or ${observation.periodType} = c.period_type)
    ), series as (
      select distinct on (indicator_id) indicator_id, segment, period_type,
        bool_or(bool_or(value is not null)) over (partition by indicator_id) as has_value
      from points group by indicator_id, segment, period_type
      order by indicator_id, ${sql.join(
        headlineOrder({
          ...dimensionKeyRank(sql`segment`, views),
          latestPeriod: sql`max(to_date)`,
          length: sql`count(*)`,
          periodLength: sql`max(${periodLengthSql(sql`period_type`, sql`from_date`, sql`to_date`)})`,
          firstPoint: sql`min(from_date::text || ':' || to_date::text)`,
        }),
        sql`, `,
      )}, ${dimensionKeyOrder(sql`segment`, views)}
    )
    select s.indicator_id, ${trendSummarySql({
      fromDate: sql`p.from_date`,
      toDate: sql`p.to_date`,
      value: sql`p.value`,
      count: sql`p.count`,
      denominator: sql`p.denominator`,
      lowerCi95: sql`p.lower_ci_95`,
      upperCi95: sql`p.upper_ci_95`,
      periodType: sql`p.period_type`,
    })} as trend,
      (select ${valueType.name} from ${indicator}
        join ${valueType} on ${valueType.id} = ${indicator.valueTypeId}
        where ${indicator.id} = s.indicator_id) as value_type,
      (select ${indicator.valueMeasure} from ${indicator}
        where ${indicator.id} = s.indicator_id) as value_measure
    from series s join points p on p.indicator_id = s.indicator_id and p.segment = s.segment
        and p.period_type = s.period_type
    where s.has_value
    group by s.indicator_id

  `);
  return new Map(
    rows.map(
      ({ indicator_id, trend, value_type, value_measure }) =>
        [
          indicator_id,
          { summary: trend, valueType: value_type, valueMeasure: value_measure },
        ] as const,
    ),
  );
}
