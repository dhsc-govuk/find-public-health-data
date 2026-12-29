import {
  ENGLAND_AREA_CODE,
  OBSERVATION_SERIES_VERSION,
  observationSegmentKey,
  observationSeriesKey,
  type TableSeriesSelection,
} from '@fphd/utils/observation-series';
import { trendDirection } from '@fphd/utils/recent-trend';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { isoDurationSql } from './age-span-sql.ts';
import type { DatabaseReader } from './client.ts';
import type {
  IndicatorAreaData,
  IndicatorObservation,
} from './indicator-observation-repository.ts';
import type { ViewSet } from './schema/index.ts';

type Result = Map<
  string,
  { areaData: IndicatorAreaData[]; tableSeries?: TableSeriesSelection[]; sexes?: string[] }
>;

async function readPoints(
  db: DatabaseReader,
  views: ViewSet,
  ids: string[],
  benchmarkIds: string[],
  englandId?: string,
) {
  const {
    dimensionType,
    dimensionValue,
    dimensionValueAgeRange: ages,
    noteType,
    observation,
    observationNote,
  } = views;
  if (!ids.length && !benchmarkIds.length) return [];
  // England's points are read once for all the sources, through the index on indicator and area.
  // When each source is joined to them directly, Postgres chooses the index on indicator and dates
  // instead, and reads every area's points for the period once for each compared area.
  return db.execute<{
    id: string;
    indicatorId: string;
    areaId: string;
    point: IndicatorObservation;
  }>(sql`
    with sources as materialized (
      select o.indicator_id, o.dimension_key, o.from_date, o.to_date, o.period_type
      from ${observation} o where o.id = any(${`{${benchmarkIds.join(',')}}`}::uuid[])
    ), england as materialized (
      select o.id, o.indicator_id, o.dimension_key, o.from_date, o.to_date, o.period_type
      from ${observation} o
      where o.area_id = ${englandId ?? null}::uuid
        and o.indicator_id = any(array(select indicator_id from sources))
        and o.from_date = any(array(select from_date from sources))
    ), benchmarks as (
      select england.id from sources source
      join england on england.indicator_id = source.indicator_id
        and england.dimension_key = source.dimension_key
        and england.from_date = source.from_date and england.to_date = source.to_date
        and england.period_type is not distinct from source.period_type
    ), wanted as (select unnest(${`{${ids.join(',')}}`}::uuid[]) as id union select id from benchmarks)
    , points as materialized (
      select o.* from ${observation} o where o.id = any(array(select id from wanted))
    ), dimensions as materialized (
      select k.dimension_key, coalesce(jsonb_agg(jsonb_build_object(
        'type', dt.name, 'value', dv.name, 'dimensionClass', dt.dimension_class,
        'sortOrder', dv.sort_order) || jsonb_strip_nulls(jsonb_build_object(
        'ageFrom', ${isoDurationSql(sql`age.age_from_value`, sql`age.age_from_unit`)},
        'ageUnder', ${isoDurationSql(sql`age.age_under_value`, sql`age.age_under_unit`)}))
        order by dt.name) filter (where dv.id is not null), '[]'::jsonb) as data
      from (select distinct dimension_key from points) k
      left join lateral unnest(string_to_array(k.dimension_key, ',')::uuid[]) key(id) on true
      left join ${dimensionValue} dv on dv.id = key.id
      left join ${dimensionType} dt on dt.id = dv.dimension_type_id
      left join ${ages} age on age.id = dv.id
      group by k.dimension_key
    ), notes as materialized (
      select n.observation_id, jsonb_agg(jsonb_build_object('text', nt.text,
        'category', nt.category) order by nt.id) as data
      from ${observationNote} n join ${noteType} nt on nt.id = n.note_type_id
      where n.observation_id = any(array(select id from wanted))
      group by n.observation_id
    )
    select o.id, o.indicator_id as "indicatorId", o.area_id as "areaId", jsonb_build_object(
      'fromDate', o.from_date, 'toDate', o.to_date, 'value', o.value,
      'count', coalesce(o.count, o.numerator), 'denominator', o.denominator,
      'lowerCi95', o.lower_ci_95, 'upperCi95', o.upper_ci_95,
      'lowerCi998', o.lower_ci_998, 'upperCi998', o.upper_ci_998,
      'dimensions', d.data, 'notes', coalesce(n.data, '[]'::jsonb)
    ) || case when o.period_type is null then '{}'::jsonb
      else jsonb_build_object('periodType', o.period_type) end as point from points o join dimensions d on d.dimension_key = o.dimension_key
    left join notes n on n.observation_id = o.id
  `);
}

/**
 * The elected series of each indicator the read model can answer for. An indicator is left out of
 * the result when its read model is missing or awaiting its rebuild, or when a publication hid its
 * points during the read, and the caller works it out from its observations. The result is
 * undefined when the read model can answer for none of the indicators.
 */
export async function getIndicatorSeriesData(
  db: DatabaseReader,
  views: ViewSet,
  indicatorIds: string[],
  codes: string[],
  mode: 'ranking' | 'recent' | 'latest' | 'sparkline',
  includePopulationKeys = false,
): Promise<Result | undefined> {
  const {
    area,
    indicator,
    observationSeriesBatch: batches,
    observationSeries: series,
    valueType,
  } = views;
  if (!indicatorIds.length || !codes.length) return new Map();
  const areas = await db
    .select({ id: area.id, code: area.code, name: area.name })
    .from(area)
    .where(inArray(area.code, codes));
  if (new Set(areas.map(({ code }) => code)).size !== areas.length) return undefined;
  const loaded = await db
    .select({
      indicatorId: batches.indicatorId,
      version: batches.version,
      valueType: valueType.name,
      valueMeasure: indicator.valueMeasure,
      series: {
        indicatorId: series.indicatorId,
        areaId: series.areaId,
        dimensionKey: series.dimensionKey,
        sex: series.sex,
        periodType: series.periodType,
        variants: series.variants,
        latestObservationId: series.latestObservationId,
        rankingObservationId: series.rankingObservationId,
        recentObservationIds: series.recentObservationIds,
        sparklineObservationIds:
          mode === 'sparkline' ? series.sparklineObservationIds : sql<string[] | null>`null`,
        trend: series.trend,
      },
    })
    .from(batches)
    .leftJoin(indicator, eq(indicator.id, batches.indicatorId))
    .leftJoin(valueType, eq(valueType.id, indicator.valueTypeId))
    .leftJoin(
      series,
      and(
        eq(series.indicatorId, batches.indicatorId),
        mode === 'ranking'
          ? undefined
          : or(
              and(eq(series.sex, ''), eq(series.periodType, 'all')),
              sql`${series.variants} @> jsonb_build_array(jsonb_build_object(
                'sex', ${series.sex}, 'periodType', ${series.periodType}))`,
            ),
        inArray(
          series.areaId,
          areas.map(({ id }) => id),
        ),
      ),
    )
    .where(inArray(batches.indicatorId, indicatorIds));
  // The batch marker distinguishes missing data from a read model awaiting its rebuild.
  const built = new Set(
    loaded
      .filter(({ version }) => version === OBSERVATION_SERIES_VERSION)
      .map(({ indicatorId }) => indicatorId),
  );
  const withoutSparkline = new Set(
    loaded.flatMap(({ indicatorId, series }) =>
      mode === 'sparkline' && series?.sparklineObservationIds === null ? [indicatorId] : [],
    ),
  );
  const current = indicatorIds.filter((id) => built.has(id) && !withoutSparkline.has(id));
  if (!current.length) return undefined;
  const isCurrent = new Set(current);
  const rows = loaded.flatMap(({ indicatorId, series }) =>
    series && isCurrent.has(indicatorId) ? [series] : [],
  );
  const ordered = codes.flatMap((code) => {
    const match = areas.find((entry) => entry.code === code);
    return match ? [match] : [];
  });
  const rankingRows = new Map(
    current.map((indicatorId) => {
      const selected = rows.filter((row) => row.indicatorId === indicatorId);
      const forArea = (id: string) => selected.filter((row) => row.areaId === id);
      const first = ordered.find((a) => forArea(a.id).length);
      const locals = ordered.filter((a) => a.code !== ENGLAND_AREA_CODE);
      const compared = locals.length ? locals : ordered;
      const variant = (first ? forArea(first.id)[0]?.variants : [])?.find((variant) =>
        compared.some((a) =>
          forArea(a.id).some(
            (row) => row.sex === variant.sex && row.periodType === variant.periodType,
          ),
        ),
      );
      return [
        indicatorId,
        compared.flatMap((a) =>
          forArea(a.id).filter(
            (row) => row.sex === variant?.sex && row.periodType === variant?.periodType,
          ),
        ),
      ] as const;
    }),
  );
  const pointsWanted = new Map(
    current.map((indicatorId) => {
      const pointIds =
        mode === 'ranking'
          ? (rankingRows.get(indicatorId) ?? []).flatMap(({ rankingObservationId }) =>
              rankingObservationId ? [rankingObservationId] : [],
            )
          : rows
              .filter((row) => row.indicatorId === indicatorId)
              .flatMap((row) => [
                row.latestObservationId,
                ...(mode === 'latest' ? [] : row.recentObservationIds),
                ...(mode === 'sparkline' ? (row.sparklineObservationIds ?? []) : []),
              ]);
      return [indicatorId, pointIds] as const;
    }),
  );
  const wanted = new Set([...pointsWanted.values()].flat());
  const england = areas.find((a) => a.code === ENGLAND_AREA_CODE);
  const benchmarkIds = england
    ? [
        ...new Set(
          mode === 'ranking'
            ? [...rankingRows.values()].flatMap((selected) =>
                selected.flatMap((row) =>
                  row.rankingObservationId ? [row.rankingObservationId] : [],
                ),
              )
            : rows.filter((row) => row.areaId !== england.id).map((row) => row.latestObservationId),
        ),
      ]
    : [];
  const extra = await readPoints(db, views, [...wanted], benchmarkIds, england?.id);
  const trendSettings = new Map(
    loaded.map(({ indicatorId, valueType, valueMeasure }) => [
      indicatorId,
      { valueType, valueMeasure },
    ]),
  );
  const byId = new Map(extra.map((row) => [row.id, row.point]));
  // A publication can change after the marker read and hide the selected points.
  const answered = current.filter((id) => pointsWanted.get(id)?.every((point) => byId.has(point)));
  if (!answered.length) return undefined;
  const result: Result = new Map();
  for (const indicatorId of answered) {
    const selected = rows.filter((row) => row.indicatorId === indicatorId);
    const forArea = (id: string) => selected.filter((row) => row.areaId === id);
    if (mode === 'ranking') {
      const chosen = rankingRows.get(indicatorId) ?? [];
      const latest = chosen
        .flatMap((row) => {
          const point = row.rankingObservationId ? byId.get(row.rankingObservationId) : undefined;
          return point ? [point] : [];
        })
        .sort(
          (a, b) => b.toDate.localeCompare(a.toDate) || b.fromDate.localeCompare(a.fromDate),
        )[0];
      result.set(indicatorId, {
        sexes: [
          ...new Set(
            selected.flatMap(({ variants }) =>
              variants.flatMap(({ sexes, sex }) => sexes ?? (sex ? [sex] : [])),
            ),
          ),
        ],
        areaData: ordered.map((a) => {
          const pointId = chosen.find((row) => row.areaId === a.id)?.rankingObservationId;
          const point =
            a.code === ENGLAND_AREA_CODE && ordered.some((area) => area.code !== ENGLAND_AREA_CODE)
              ? extra.find(
                  (row) =>
                    row.indicatorId === indicatorId &&
                    row.areaId === a.id &&
                    row.point.fromDate === latest?.fromDate &&
                    row.point.toDate === latest?.toDate &&
                    latest &&
                    observationSegmentKey(row.point) === observationSegmentKey(latest),
                )?.point
              : pointId
                ? byId.get(pointId)
                : undefined;
          return {
            areaCode: a.code,
            areaName: a.name,
            ...(includePopulationKeys
              ? {
                  // Sorted, since the rows come back in no fixed order and equal reads should match.
                  populationKeys: [...new Set(forArea(a.id).map((row) => row.dimensionKey))].sort(),
                }
              : {}),
            observations:
              point && point.fromDate === latest?.fromDate && point.toDate === latest?.toDate
                ? [point]
                : [],
          };
        }),
      });
      continue;
    }
    const trend = trendSettings.get(indicatorId) ?? { valueType: null, valueMeasure: null };
    const choices = new Map<string, TableSeriesSelection>();
    const points = new Map<string, Map<string, IndicatorObservation>>();
    const add = (id: string, point: IndicatorObservation) => {
      let group = points.get(id);
      if (!group) {
        group = new Map();
        points.set(id, group);
      }
      group.set(`${point.fromDate}:${point.toDate}:${observationSegmentKey(point)}`, point);
    };
    const choice = (sex: string, periodType: TableSeriesSelection['periodType']) => {
      const key = `${sex}|${periodType}`;
      let entry = choices.get(key);
      if (!entry) {
        entry = { sex, periodType, segments: {}, trends: {}, rowOrder: {}, headlines: {} };
        choices.set(key, entry);
      }
      return entry;
    };
    for (const a of ordered) {
      const areaRows = forArea(a.id);
      for (const [index, variant] of (
        areaRows[0]?.variants ?? [{ sex: '', periodType: 'all' as const }]
      ).entries()) {
        const entry = choice(variant.sex, variant.periodType);
        if (entry.rowOrder) entry.rowOrder[a.code] = index;
        if (variant.headline && entry.headlines) entry.headlines[a.code] = true;
      }
      for (const row of areaRows) {
        const latest = byId.get(row.latestObservationId);
        if (!latest) continue;
        const entry = choice(row.sex, row.periodType);
        if (row.sex === '' && row.periodType === 'all' && entry.headlines)
          entry.headlines[a.code] = true;
        entry.segments[a.code] = observationSeriesKey(latest);
        if (entry.trends) entry.trends[a.code] = trendDirection(row.trend, trend);
        add(a.id, latest);
        if (mode !== 'latest')
          for (const id of row.recentObservationIds) {
            const point = byId.get(id);
            if (point) add(a.id, point);
          }
      }
    }
    if (mode === 'sparkline')
      for (const row of extra) if (row.indicatorId === indicatorId) add(row.areaId, row.point);
    if (england)
      for (const row of extra)
        if (row.indicatorId === indicatorId && row.areaId === england.id)
          add(england.id, row.point);
    result.set(indicatorId, {
      tableSeries: [...choices.values()],
      areaData: ordered.map((a) => ({
        areaCode: a.code,
        areaName: a.name,
        observations: [...(points.get(a.id)?.values() ?? [])].sort(
          (a, b) =>
            a.fromDate.localeCompare(b.fromDate) ||
            a.toDate.localeCompare(b.toDate) ||
            observationSegmentKey(a).localeCompare(observationSegmentKey(b)),
        ),
      })),
    });
  }
  return result;
}
