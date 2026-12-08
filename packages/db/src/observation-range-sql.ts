import { count, type SQLWrapper, sql } from 'drizzle-orm';

import type { ViewSet } from './schema/published.ts';

export function observationSegmentSql(valueName: SQLWrapper, typeName: SQLWrapper) {
  return sql<string>`coalesce(string_agg(${valueName}, '|' ORDER BY ${typeName} COLLATE "C"), '')`;
}

/**
 * A JSON object from each of the given dimension keys to its segment, which callers read with
 * `->>`. It is an uncorrelated subquery, so Postgres builds it once per statement. Each key's
 * dimension values are read once, however many observations share the key, and the lookup costs
 * the same whatever Postgres estimates the number of observations to be.
 */
export function segmentsByKeySql(
  dimensionKeys: SQLWrapper,
  { dimensionType, dimensionValue }: Pick<ViewSet, 'dimensionType' | 'dimensionValue'>,
) {
  return sql`(select jsonb_object_agg(segments.dimension_key, segments.segment) from (
    select keys.dimension_key,
      ${observationSegmentSql(dimensionValue.name, dimensionType.name)} as segment
    from (${dimensionKeys}) keys (dimension_key)
    left join lateral unnest(string_to_array(keys.dimension_key, ',')::uuid[]) key (id) on true
    left join ${dimensionValue} on ${dimensionValue.id} = key.id
    left join ${dimensionType} on ${dimensionType.id} = ${dimensionValue.dimensionTypeId}
    group by keys.dimension_key
  ) segments)`;
}

export function observationRangeSql(value: SQLWrapper) {
  return {
    min: sql<number>`min(${value})`.as('min'),
    max: sql<number>`max(${value})`.as('max'),
    p25: sql<number>`(percentile_cont(ARRAY[0.25, 0.75]) WITHIN GROUP (ORDER BY ${value}))[1]`.as(
      'p25',
    ),
    p75: sql<number>`(percentile_cont(ARRAY[0.25, 0.75]) WITHIN GROUP (ORDER BY ${value}))[2]`.as(
      'p75',
    ),
    // Ties stay in the group of their first rank because charts advance only past a cutoff.
    quintileCutoffs: sql<number[] | null>`CASE WHEN ${count()} >= 5 THEN
      percentile_disc(ARRAY[0.2, 0.4, 0.6, 0.8]) WITHIN GROUP (ORDER BY ${value})
    END`.as('quintile_cutoffs'),
  };
}
