import { ENGLAND_AREA_CODE, type ObservationPeriodType } from '@fphd/utils/observation-series';
import { and, count, eq, inArray, isNotNull, type SQL, sql } from 'drizzle-orm';
import type { DatabaseReader } from './client.ts';
import {
  completeIndicatorDetail,
  getIndicatorDetailsByIds,
  type IndicatorDetail,
} from './indicator-repository.ts';
import { observationPeriodSql } from './observation-series-sql.ts';
import type { ViewSet } from './schema/index.ts';

/** Fewer areas than this can't be split into tenths. */
const MIN_RANKED_AREAS = 10;

/** An area's place among the areas of its type, where 1 is best or worst and ties share a place. */
interface InterestRank {
  best: number;
  worst: number;
  areas: number;
}

interface IndicatorOfInterest
  extends Pick<
    IndicatorDetail,
    'shortId' | 'slug' | 'name' | 'unit' | 'yearType' | 'polarity' | 'comparatorMethod'
  > {
  /** The sex the figures are for, where the indicator has none for everyone together. */
  sex: string | null;
  fromDate: string;
  toDate: string;
  periodType: ObservationPeriodType | null;
  value: number;
  lowerCi95: number | null;
  upperCi95: number | null;
  englandValue: number | null;
  /** Null unless the area is in the best or worst tenth of its type at the latest period. */
  rank: InterestRank | null;
  /** The first of the last five periods, when the area was in the same tenth at every one. */
  persistentSince: {
    fromDate: string;
    toDate: string;
    periodType: ObservationPeriodType | null;
  } | null;
}

export interface IndicatorsOfInterest {
  /** How many areas the area is ranked among, or 0 where its type isn't ranked. */
  rankedAreas: number;
  indicators: IndicatorOfInterest[];
}

type InterestRow = {
  indicator_id: string;
  sex: string;
  from_date: string;
  to_date: string;
  period_type: ObservationPeriodType | null;
  value: number;
  lower_ci_95: number | null;
  upper_ci_95: number | null;
  england_value: number | null;
  areas: number | null;
  best: number | null;
  worst: number | null;
  since_from: string | null;
  since_to: string | null;
  since_type: ObservationPeriodType | null;
};

const COUNCIL_PREFIXES = {
  upper: ['E06', 'E08', 'E09', 'E10'],
  lower: ['E06', 'E07', 'E08', 'E09'],
};

/** The GSS prefixes of the areas an area is ranked among: its council tier, or its own type. */
function rankedAreaPrefixes(code: string, tier: 'upper' | 'lower' = 'upper'): string[] {
  const prefix = code.slice(0, 3);
  // Thousands of neighbourhoods would make a tenth hundreds of places, not areas that stand out.
  if (prefix === 'E02') return [];
  if (!COUNCIL_PREFIXES.upper.includes(prefix) && !COUNCIL_PREFIXES.lower.includes(prefix))
    return [prefix];
  return COUNCIL_PREFIXES[tier].includes(prefix)
    ? COUNCIL_PREFIXES[tier]
    : COUNCIL_PREFIXES[tier === 'upper' ? 'lower' : 'upper'];
}

/**
 * The indicators an area stands out for: its headline value's interval excludes England's value,
 * or it is in the best or worst tenth of its type. Only indicators where a higher or lower value
 * is better can say which. The headline series and its last five periods come from the read model
 * built at publication.
 */
export async function listIndicatorsOfInterest(
  db: DatabaseReader,
  views: ViewSet,
  areaCode: string,
  tier?: 'upper' | 'lower',
): Promise<IndicatorsOfInterest> {
  if (areaCode === ENGLAND_AREA_CODE) return { rankedAreas: 0, indicators: [] };
  const { area, areaType, indicator, observation, observationSeries: series } = views;
  const prefixes = rankedAreaPrefixes(areaCode, tier);
  const isPeer = prefixes.length
    ? and(
        eq(area.isCurrent, true),
        inArray(sql`left(${area.code}, 3)`, prefixes),
        // Abolished councils stay current, but their area types are in no display group.
        inArray(
          area.areaTypeId,
          db.select({ id: areaType.id }).from(areaType).where(isNotNull(areaType.displayGroup)),
        ),
      )
    : sql`false`;
  const [peerCount] = await db.select({ total: count() }).from(area).where(isPeer);
  const rankedAreas = peerCount?.total ?? 0;
  const samePoint = sql`o.indicator_id = p.indicator_id and o.from_date = p.from_date
    and o.to_date = p.to_date and o.dimension_key = p.dimension_key
    and o.period_type is not distinct from p.period_type`;
  // Annual and multi-year figures share a segment, so only the length of the period tells them apart.
  const sameLength = (row: SQL) => sql`(o.period_type is not null
    or ${observationPeriodSql(sql`o.from_date`, sql`o.to_date`)}
      = ${observationPeriodSql(sql`${row}.from_date`, sql`${row}.to_date`)})`;
  const better = sql`case when p.polarity = 'higher-is-better'
    then o.value > p.value else o.value < p.value end`;
  const worse = sql`case when p.polarity = 'higher-is-better'
    then o.value < p.value else o.value > p.value end`;
  // Ties can put an area in both tenths, where it stands out in neither.
  const inBest = sql`(best <= areas * 0.1 and worst > areas * 0.1)`;
  const inWorst = sql`(worst <= areas * 0.1 and best > areas * 0.1)`;
  const placed = sql`(
    select count(*)::int as areas, (count(*) filter (where ${better}) + 1)::int as best,
      (count(*) filter (where ${worse}) + 1)::int as worst
    from ${observation} o join peers on peers.id = o.area_id
    where ${samePoint} and o.value is not null
  )`;
  // The stored periods skip any the area has no value for, so five of them can span a gap.
  const missedPeriod = sql`
    select 1 from ${observation} o join peers on peers.id = o.area_id
    where o.indicator_id = h.indicator_id and o.dimension_key = h.dimension_key
      and o.period_type is not distinct from h.period_type and ${sameLength(sql`h`)}
      and o.value is not null and o.to_date < h.to_date
      and o.to_date > (select min(x.to_date) from ${observation} x where x.id = any(h.ids))
      and (o.from_date, o.to_date) not in (
        select x.from_date, x.to_date from ${observation} x where x.id = any(h.ids)
      )
    group by o.from_date, o.to_date having count(*) >= ${MIN_RANKED_AREAS}`;
  const rows = await db.execute<InterestRow>(sql`
    with headline as materialized (
      select s.indicator_id, s.sex, s.period_type as series_period, s.dimension_key, i.polarity,
        s.recent_observation_ids as ids
      from ${series} s
      join ${area} a on a.id = s.area_id and a.code = ${areaCode} and a.is_current
      join ${indicator} i on i.id = s.indicator_id
      -- The variants are the rows a table shows: one for each sex when no total is published.
      where exists (select 1 from jsonb_array_elements(s.variants) v
          where v ->> 'sex' = s.sex and v ->> 'periodType' = s.period_type)
        and i.polarity in ('higher-is-better', 'lower-is-better')
        and cardinality(s.recent_observation_ids) > 0
    ), england as materialized (
      select id from ${area} where code = ${ENGLAND_AREA_CODE} and is_current
    ), peers as materialized (
      select id from ${area} where ${rankedAreas >= MIN_RANKED_AREAS ? isPeer : sql`false`}
    ), latest as materialized (
      select h.*, o.from_date, o.to_date, o.period_type, o.value, o.lower_ci_95, o.upper_ci_95
      from headline h join ${observation} o on o.id = h.ids[1]
    ), standing as materialized (
      select p.*, e.value as england_value, r.areas, r.best, r.worst,
        -- Once enough of its type have newer figures to rank, an area's older place is out of date.
        coalesce(r.areas >= ${MIN_RANKED_AREAS} and not exists (
          select 1 from ${observation} o join peers on peers.id = o.area_id
          where o.indicator_id = p.indicator_id and o.dimension_key = p.dimension_key
            and o.period_type is not distinct from p.period_type
            and ${sameLength(sql`p`)} and o.from_date >= p.from_date and o.to_date > p.to_date and o.value is not null
          group by o.from_date, o.to_date having count(*) >= ${MIN_RANKED_AREAS}
        ), false) as ranked
      from latest p
      left join lateral (
        select o.value from ${observation} o join england on england.id = o.area_id
        where ${samePoint} limit 1
      ) e on true
      cross join lateral ${placed} r
    ), placed as (
      select s.*, ranked and ${inBest} as in_best, ranked and ${inWorst} as in_worst
      from standing s
    ), persistent as (
      select p.indicator_id, p.sex, p.series_period,
        (array_agg(p.from_date order by p.n desc))[1] as since_from,
        (array_agg(p.to_date order by p.n desc))[1] as since_to,
        (array_agg(p.period_type order by p.n desc))[1] as since_type
      from (
        select h.indicator_id, h.sex, h.series_period, h.dimension_key, h.polarity, h.in_best, h.in_worst, r.n,
          o.from_date, o.to_date, o.period_type, o.value
        from placed h cross join lateral unnest(h.ids) with ordinality r(id, n)
        join ${observation} o on o.id = r.id
        where (h.in_best or h.in_worst) and cardinality(h.ids) = 5 and not exists (
          ${missedPeriod}
        )
      ) p cross join lateral ${placed} r
      group by p.indicator_id, p.sex, p.series_period
      having bool_and(areas >= ${MIN_RANKED_AREAS}
        and case when p.in_best then ${inBest} else ${inWorst} end)
    )
    select p.indicator_id, p.sex, p.from_date::text, p.to_date::text, p.period_type, p.value,
      p.lower_ci_95, p.upper_ci_95, p.england_value,
      case when in_best or in_worst then areas end as areas,
      case when in_best or in_worst then best end as best,
      case when in_best or in_worst then worst end as worst,
      since_from::text, since_to::text, since_type
    from placed p left join persistent on persistent.indicator_id = p.indicator_id
      and persistent.sex = p.sex and persistent.series_period = p.series_period
    where in_best or in_worst or lower_ci_95 > england_value or upper_ci_95 < england_value
  `);
  const details = await getIndicatorDetailsByIds(db, views, [
    ...new Set(rows.map(({ indicator_id }) => indicator_id)),
  ]);
  const indicators = rows
    .flatMap((row) => {
      const found = details.get(row.indicator_id);
      const detail = found && completeIndicatorDetail(found);
      if (!detail) return [];
      const { shortId, slug, name, unit, yearType, polarity, comparatorMethod } = detail;
      const { areas, best, worst, since_from, since_to } = row;
      return [
        {
          shortId,
          slug,
          name,
          unit,
          yearType,
          polarity,
          comparatorMethod,
          sex: row.sex || null,
          fromDate: row.from_date,
          toDate: row.to_date,
          periodType: row.period_type,
          value: row.value,
          lowerCi95: row.lower_ci_95,
          upperCi95: row.upper_ci_95,
          englandValue: row.england_value,
          rank: areas && best && worst ? { areas, best, worst } : null,
          persistentSince:
            since_from && since_to
              ? { fromDate: since_from, toDate: since_to, periodType: row.since_type }
              : null,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name) || (a.sex ?? '').localeCompare(b.sex ?? ''));
  return { rankedAreas, indicators };
}
