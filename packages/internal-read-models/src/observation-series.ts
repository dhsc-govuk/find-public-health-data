import {
  type Database,
  dimensionKeyOrder,
  dimensionKeyRank,
  headlineOrder,
  observationPeriodSql,
  periodLengthSql,
  schema,
  type Transaction,
  trendSummarySql,
} from '@fphd/db';
import {
  ENGLAND_AREA_CODE,
  OBSERVATION_SERIES_VERSION,
  SEX_DIMENSION_NAME,
} from '@fphd/utils/observation-series';
import type { TrendSummary } from '@fphd/utils/recent-trend';
import {
  and,
  count,
  countDistinct,
  eq,
  max,
  not,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { visibleObservations } from './observation-visibility.ts';
import type { ReadModelTiming } from './read-models.ts';

const {
  area,
  dimensionType,
  dimensionValue,
  dimensionValueAgeRange,
  observationSeries,
  observationSeriesBatch,
  observation,
} = schema;

const headlineDimensions = { dimensionType, dimensionValue, dimensionValueAgeRange };

type Executor = Database | Transaction;
type PeriodType = schema.ObservationSeriesVariant['periodType'];

/** The latest five non-null `column` values of a group, newest period first. */
function recentNonNull<T>(
  column: SQL | AnyPgColumn,
  points: { fromDate: SQL | AnyPgColumn; toDate: SQL | AnyPgColumn; value: SQL | AnyPgColumn },
) {
  return sql<T[]>`coalesce(
    (array_agg(${column} ORDER BY ${points.fromDate} DESC, ${points.toDate} DESC)
      FILTER (WHERE ${points.value} IS NOT NULL))[1:5],
    '{}'
  )`;
}

/**
 * Inserts the series a table or ranking shows for each area, sex and period type of one
 * indicator's published data, in the order `headlineOrder` gives.
 */
async function insertSeries(
  tx: Executor,
  indicatorId: string,
  uploadBatchId: string,
  batchIds: readonly string[],
  publishedFrom: string | null,
  periodFilter: SQL | undefined,
): Promise<void> {
  const sexValues = tx.$with('sex_values').as(
    tx
      .select({
        id: sql<string>`${dimensionValue.id}::text`.as('id'),
        name: dimensionValue.name,
        sortOrder: dimensionValue.sortOrder,
      })
      .from(dimensionValue)
      .innerJoin(dimensionType, eq(dimensionType.id, dimensionValue.dimensionTypeId))
      .where(eq(dimensionType.name, SEX_DIMENSION_NAME)),
  );

  const source = tx.$with('source').as(
    tx
      .select({
        id: observation.id,
        areaId: observation.areaId,
        dimensionKey: observation.dimensionKey,
        fromDate: observation.fromDate,
        toDate: observation.toDate,
        value: observation.value,
        sourcePeriodType: observation.periodType,
        count: sql<number | null>`coalesce(${observation.count}, ${observation.numerator})`.as(
          'count',
        ),
        denominator: observation.denominator,
        lowerCi95: observation.lowerCi95,
        upperCi95: observation.upperCi95,
      })
      .from(observation)
      .where(
        and(
          visibleObservations(indicatorId, batchIds, publishedFrom),
          eq(observation.isCurrentSeries, true),
          periodFilter,
        ),
      ),
  );

  const periods = sql`(VALUES (
    ${observationPeriodSql(source.fromDate, source.toDate, source.sourcePeriodType)}
  )) AS periods(period_type)`;
  // Dimension keys contain UUIDs, so locale comparisons add cost without changing equality.
  const points = tx.$with('points').as(
    tx
      .select({
        id: source.id,
        areaId: source.areaId,
        dimensionKey: sql<string>`${source.dimensionKey} COLLATE "C"`.as('dimension_key'),
        fromDate: source.fromDate,
        toDate: source.toDate,
        value: source.value,
        count: source.count,
        denominator: source.denominator,
        lowerCi95: source.lowerCi95,
        upperCi95: source.upperCi95,
        periodType: sql<PeriodType>`periods.period_type`.as('period_type'),
      })
      .from(source)
      .crossJoinLateral(periods),
  );

  const segments = tx.$with('segments').as(
    tx
      .select({
        areaId: points.areaId,
        dimensionKey: points.dimensionKey,
        periodType: points.periodType,
        sex: sql<string>`coalesce(
          (SELECT ${sexValues.id} FROM ${sexValues}
           WHERE position(${sexValues.id} in ${points.dimensionKey}) > 0 LIMIT 1),
          ''
        )`.as('sex'),
        length: count().as('length'),
        periodLength:
          sql<number>`max(${periodLengthSql(points.periodType, points.fromDate, points.toDate)})`.as(
            'period_length',
          ),
        latestPeriod: sql<string>`max(${points.toDate})`.as('latest_period'),
        firstPoint: sql<string>`min(${points.fromDate}::text || ':' || ${points.toDate}::text)`.as(
          'first_point',
        ),
        latestId: sql<string>`(array_agg(${points.id}
          ORDER BY ${points.fromDate} DESC, ${points.toDate} DESC))[1]`.as('latest_id'),
        rankingId: sql<string | null>`(array_agg(${points.id}
          ORDER BY ${points.toDate} DESC, ${points.fromDate} DESC)
          FILTER (WHERE ${points.value} IS NOT NULL))[1]`.as('ranking_id'),
        recentIds: recentNonNull<string>(points.id, points).as('recent_ids'),
        sparklineIds: sql<
          string[]
        >`(array_agg(${points.id} ORDER BY ${points.fromDate} DESC, ${points.toDate} DESC))[1:8]`.as(
          'sparkline_ids',
        ),
        trend: trendSummarySql(points).as('trend'),
      })
      .from(points)
      .groupBy(points.areaId, points.dimensionKey, points.periodType),
  );

  const areas = tx.$with('areas').as(
    tx
      .select({
        areaId: segments.areaId,
        aggregate: sql<boolean>`bool_or(${segments.sex} = '')`.as('aggregate'),
        periodCount: countDistinct(segments.periodType).as('period_count'),
        sexIds: sql<string[]>`array_remove(array_agg(distinct ${segments.sex}), '')`.as(
          'area_sex_ids',
        ),
      })
      .from(segments)
      .groupBy(segments.areaId),
  );

  const sexChoices = tx
    .select({
      areaId: areas.areaId,
      sex: sexValues.name,
      periodType: sql<PeriodType>`CASE
        WHEN ${areas.periodCount} > 1 THEN ${segments.periodType} ELSE 'all'
      END`,
      sexOrder: sexValues.sortOrder,
      periodOrder: sql<number>`max(${segments.periodLength})`,
    })
    .from(segments)
    .innerJoin(areas, eq(areas.areaId, segments.areaId))
    .innerJoin(sexValues, eq(sexValues.id, segments.sex))
    .where(not(sql`${areas.aggregate}`))
    .groupBy(
      areas.areaId,
      areas.periodCount,
      sexValues.name,
      sexValues.sortOrder,
      segments.periodType,
    );
  const choices = tx.$with('choices').as(
    tx
      .select({
        areaId: areas.areaId,
        sex: sql<string>`''`.as('choice_sex'),
        periodType: sql<PeriodType>`'all'`.as('choice_period_type'),
        sexOrder: sql<number>`0`.as('sex_order'),
        periodOrder: sql<number>`0`.as('period_order'),
      })
      .from(areas)
      .where(sql`${areas.aggregate}`)
      .union(sexChoices),
  );
  const seriesChoices = tx.$with('series_choices').as(
    tx
      .select({ areaId: choices.areaId, sex: choices.sex, periodType: choices.periodType })
      .from(choices)
      .union(
        tx
          .select({
            areaId: areas.areaId,
            sex: sql<string>`''`,
            periodType: sql<PeriodType>`'all'`,
          })
          .from(areas),
      )
      .union(
        tx
          .select({
            areaId: segments.areaId,
            sex: sexValues.name,
            periodType: sql<PeriodType>`'all'`,
          })
          .from(segments)
          .innerJoin(sexValues, eq(sexValues.id, segments.sex)),
      ),
  );

  // Ranking a dimension key looks up its dimensions and age, so each distinct key is ranked once.
  const keys = tx
    .$with('keys')
    .as(tx.selectDistinct({ dimensionKey: segments.dimensionKey }).from(segments));
  const rank = dimensionKeyRank(keys.dimensionKey, headlineDimensions);
  const keyRanks = tx.$with('key_ranks').as(
    tx
      .select({
        rankedKey: sql<string>`${keys.dimensionKey}`.as('ranked_key'),
        otherDimensions: rank.otherDimensions.as('other_dimensions'),
        dimensions: rank.dimensions.as('dimension_count'),
        ageOpen: rank.ageOpen.as('age_open'),
        ageSpan: rank.ageSpan.as('age_span'),
      })
      .from(keys),
  );

  // Each segment is a candidate for all sexes together and for its own sex.
  const candidateColumns = {
    areaId: segments.areaId,
    dimensionKey: segments.dimensionKey,
    periodType: segments.periodType,
    length: segments.length,
    latestPeriod: segments.latestPeriod,
    firstPoint: segments.firstPoint,
    periodLength: segments.periodLength,
    otherDimensions: keyRanks.otherDimensions,
    dimensions: keyRanks.dimensions,
    ageOpen: keyRanks.ageOpen,
    ageSpan: keyRanks.ageSpan,
    latestId: segments.latestId,
    rankingId: segments.rankingId,
    recentIds: segments.recentIds,
    sparklineIds: segments.sparklineIds,
    trend: segments.trend,
  };
  const candidates = tx.$with('candidates').as(
    tx
      .select({
        ...candidateColumns,
        sex: sql<string>`${seriesChoices.sex}`.as('sex'),
        periodType: sql<PeriodType>`${seriesChoices.periodType}`.as('period_type'),
      })
      .from(segments)
      .innerJoin(keyRanks, eq(keyRanks.rankedKey, segments.dimensionKey))
      .innerJoin(
        seriesChoices,
        and(
          eq(seriesChoices.areaId, segments.areaId),
          or(
            eq(seriesChoices.periodType, 'all'),
            eq(seriesChoices.periodType, segments.periodType),
          ),
          or(
            eq(seriesChoices.sex, ''),
            sql`${seriesChoices.sex} = (
          select ${sexValues.name} from ${sexValues} where ${sexValues.id} = ${segments.sex}
        )`,
          ),
        ),
      ),
  );

  const winners = tx.$with('winners').as(
    tx
      .selectDistinctOn([candidates.areaId, candidates.sex, candidates.periodType])
      .from(candidates)
      .orderBy(
        candidates.areaId,
        candidates.sex,
        candidates.periodType,
        ...headlineOrder(candidates),
        dimensionKeyOrder(candidates.dimensionKey, headlineDimensions),
      ),
  );

  const headlines = tx.$with('headlines').as(
    tx
      .selectDistinctOn([winners.areaId])
      .from(winners)
      .where(sql`exists (select 1 from ${choices}
        where ${choices.areaId} = ${winners.areaId} and ${choices.sex} = ${winners.sex}
          and ${choices.periodType} = ${winners.periodType})`)
      .orderBy(
        winners.areaId,
        ...headlineOrder(winners),
        dimensionKeyOrder(winners.dimensionKey, headlineDimensions),
      ),
  );
  const variants = tx.$with('variants').as(
    tx
      .select({
        areaId: choices.areaId,
        variants: sql<schema.ObservationSeriesVariant[]>`jsonb_agg(
        jsonb_build_object('sex', ${choices.sex}, 'periodType', ${choices.periodType},
          'sexes', coalesce((select jsonb_agg(${sexValues.name} order by ${sexValues.sortOrder}, ${sexValues.name})
            from ${sexValues} where ${sexValues.id} = any(${areas.sexIds})), '[]'::jsonb)) ||
        case when ${headlines.areaId} is not null then '{"headline":true}'::jsonb else '{}'::jsonb end
        order by ${choices.sexOrder}, ${choices.sex}, ${choices.periodOrder}
      )`.as('variants'),
      })
      .from(choices)
      .innerJoin(areas, eq(areas.areaId, choices.areaId))
      .leftJoin(
        headlines,
        and(
          eq(headlines.areaId, choices.areaId),
          eq(headlines.sex, choices.sex),
          eq(headlines.periodType, choices.periodType),
        ),
      )
      .groupBy(choices.areaId),
  );

  await tx
    .with(
      sexValues,
      source,
      points,
      segments,
      areas,
      choices,
      seriesChoices,
      keys,
      keyRanks,
      candidates,
      winners,
      headlines,
      variants,
    )
    .insert(observationSeries)
    .select(
      tx
        .select({
          uploadBatchId: sql<string>`${uploadBatchId}::uuid`.as('upload_batch_id'),
          indicatorId: sql<string>`${indicatorId}::uuid`.as('indicator_id'),
          areaId: winners.areaId,
          dimensionKey: winners.dimensionKey,
          sex: winners.sex,
          periodType: winners.periodType,
          variants: variants.variants,
          latestObservationId: winners.latestId,
          rankingObservationId: winners.rankingId,
          recentObservationIds: winners.recentIds,
          sparklineObservationIds: winners.sparklineIds,
          trend: winners.trend,
        })
        .from(winners)
        .innerJoin(variants, eq(variants.areaId, winners.areaId)),
    );
}

/**
 * The trend summary of England's headline series, elected by `headlineOrder` across period types,
 * or null when England has no data. Cumulative endpoints cover different durations, so their
 * summary is not annual and gives no trend.
 */
async function englandTrend(
  tx: Executor,
  indicatorId: string,
  batchIds: readonly string[],
  publishedFrom: string | null,
  periodFilter: SQL | undefined,
): Promise<TrendSummary | null> {
  const [trend] = await tx
    .select({
      summary: trendSummarySql({
        fromDate: observation.fromDate,
        toDate: observation.toDate,
        value: observation.value,
        count: sql`coalesce(${observation.count}, ${observation.numerator})`,
        denominator: observation.denominator,
        lowerCi95: observation.lowerCi95,
        upperCi95: observation.upperCi95,
        periodType: observationPeriodSql(
          observation.fromDate,
          observation.toDate,
          observation.periodType,
        ),
      }),
    })
    .from(observation)
    .innerJoin(area, eq(area.id, observation.areaId))
    .where(
      and(
        visibleObservations(indicatorId, batchIds, publishedFrom),
        eq(observation.isCurrentSeries, true),
        eq(area.code, ENGLAND_AREA_CODE),
        periodFilter,
      ),
    )
    .groupBy(
      observation.areaId,
      observation.dimensionKey,
      observationPeriodSql(observation.fromDate, observation.toDate, observation.periodType),
    )
    .orderBy(
      ...headlineOrder({
        ...dimensionKeyRank(observation.dimensionKey, headlineDimensions),
        latestPeriod: sql`max(${observation.toDate})`,
        length: count(),
        periodLength: sql`max(${periodLengthSql(
          observationPeriodSql(observation.fromDate, observation.toDate, observation.periodType),
          observation.fromDate,
          observation.toDate,
        )})`,
        firstPoint: sql`min(${observation.fromDate}::text || ':' || ${observation.toDate}::text)`,
      }),
      dimensionKeyOrder(observation.dimensionKey, headlineDimensions),
    )
    .limit(1);
  return trend?.summary ?? null;
}

/**
 * The latest period end of every published observation in the batches, whatever its value or series,
 * as the "Most recent data first" sort orders by. Null when the batches have no published observations.
 */
async function latestPeriod(
  tx: Executor,
  indicatorId: string,
  batchIds: readonly string[],
  publishedFrom: string | null,
): Promise<string | null> {
  const [row] = await tx
    .select({ latest: max(observation.toDate) })
    .from(observation)
    .where(
      and(
        visibleObservations(indicatorId, batchIds, publishedFrom),
        eq(observation.isCurrentSeries, true),
      ),
    );
  return row?.latest ?? null;
}

export async function replaceObservationSeries(
  tx: Executor,
  indicatorId: string,
  batchIds: readonly string[],
  publishedFrom: string | null,
  onTiming?: (timing: ReadModelTiming) => void,
): Promise<void> {
  // The read models are stored under the version's newest batch, the one it points at.
  const uploadBatchId = batchIds.at(-1);
  let started = performance.now();
  await tx.delete(observationSeries).where(eq(observationSeries.indicatorId, indicatorId));
  await tx
    .delete(observationSeriesBatch)
    .where(eq(observationSeriesBatch.indicatorId, indicatorId));
  if (!uploadBatchId) {
    onTiming?.({ table: 'observation_series', milliseconds: performance.now() - started });
    return;
  }

  // Resolving each area's populations once keeps series-election row estimates accurate, including
  // batches with no cumulative data.
  const periods = await tx
    .select({
      areaId: observation.areaId,
      dimensionKey: observation.dimensionKey,
      periodType: max(observation.periodType),
    })
    .from(observation)
    .where(
      and(
        visibleObservations(indicatorId, batchIds, publishedFrom),
        eq(observation.isCurrentSeries, true),
        sql`${observation.periodType} like 'cumulative-quarter-%'`,
      ),
    )
    .groupBy(observation.areaId, observation.dimensionKey);
  const selected = periods.flatMap(({ areaId, dimensionKey, periodType }) =>
    periodType ? [{ areaId, dimensionKey, periodType }] : [],
  );
  const periodFilter = selected.length
    ? or(
        notInArray(
          sql`(${observation.areaId}, ${observation.dimensionKey})`,
          selected.map(({ areaId, dimensionKey }) => sql`(${areaId}, ${dimensionKey})`),
        ),
        ...selected.map(({ areaId, dimensionKey, periodType }) =>
          and(
            eq(observation.areaId, areaId),
            eq(observation.dimensionKey, dimensionKey),
            eq(observation.periodType, periodType),
          ),
        ),
      )
    : undefined;
  await insertSeries(tx, indicatorId, uploadBatchId, batchIds, publishedFrom, periodFilter);
  onTiming?.({ table: 'observation_series', milliseconds: performance.now() - started });

  // The batch row's England trend is a query of its own, so it is timed apart from the series.
  started = performance.now();
  await tx.insert(observationSeriesBatch).values({
    uploadBatchId,
    indicatorId,
    trend: await englandTrend(tx, indicatorId, batchIds, publishedFrom, periodFilter),
    latestPeriod: await latestPeriod(tx, indicatorId, batchIds, publishedFrom),
    version: OBSERVATION_SERIES_VERSION,
  });
  onTiming?.({ table: 'observation_series_batch', milliseconds: performance.now() - started });
}
