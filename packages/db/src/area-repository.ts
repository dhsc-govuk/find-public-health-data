import { and, asc, eq, exists, ilike, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';

import { ENGLAND_CODE } from './area-level-repository.ts';
import type { DatabaseReader } from './client.ts';
import { escapeLike } from './like-pattern.ts';
import type { ViewSet } from './schema/index.ts';

export interface AreaSummary {
  code: string;
  name: string;
}

export interface AreaWithParent extends AreaSummary {
  parent?: AreaSummary | null;
}

/** The statistical neighbour model the service loads, for upper tier councils. */
export const NEIGHBOUR_MODEL = 'NHS England peer groups (2024)';

export interface AreaNeighbours {
  code: string;
  /** The area's statistical neighbours' codes, most similar first. */
  neighbours: string[];
}

export interface IndicatorAreaFilters {
  scope?: 'all-data' | undefined;
  displayGroup?: string | undefined;
  query?: string | undefined;
  limit?: number | undefined;
  /** Adds each area's current parent of this area type, e.g. a council's statistical region. */
  parentType?: string | undefined;
}

export async function listIndicatorAreas(
  db: DatabaseReader,
  views: ViewSet,
  indicatorId: string,
  { displayGroup, query, limit, scope, parentType }: IndicatorAreaFilters = {},
): Promise<{ displayGroup: string; areas: AreaWithParent[] }[]> {
  const { area, areaRelationship, areaType, availableData, observation, observationSeries } = views;
  const escaped = query === undefined ? undefined : escapeLike(query);
  const ranked = db
    .select({
      displayGroup: sql<string>`coalesce(${areaType.displayGroup}, ${areaType.name})`.as(
        'display_group',
      ),
      displayOrder: areaType.displayOrder,
      code: area.code,
      name: area.name,
      // A correlated subquery keeps the parent lookup inside this one statement.
      parent: (parentType
        ? sql<AreaSummary | null>`(
            select json_build_object('code', parent.code, 'name', parent.name)
            from ${areaRelationship} relationship
            join ${area} parent on parent.id = relationship.parent_area_id
            join ${areaType} parent_type on parent_type.id = parent.area_type_id
            where relationship.child_area_id = ${area.id}
              and relationship.valid_to is null
              and parent.is_current
              and parent_type.name = ${parentType}
            order by parent.code
            limit 1
          )`
        : sql<AreaSummary | null>`null`
      ).as('parent'),
      rank: sql<number>`row_number() over (partition by coalesce(${areaType.displayGroup}, ${areaType.name}) order by ${area.name}, ${area.code})`.as(
        'rank',
      ),
    })
    .from(area)
    .innerJoin(areaType, eq(area.areaTypeId, areaType.id))
    .where(
      and(
        // The indicator's area types, read once. Joined instead, Postgres checks them once per
        // area, and each check matches the indicator against every published one.
        sql`${areaType.id} = any(array(${db
          .select({ areaTypeId: availableData.areaTypeId })
          .from(availableData)
          .where(eq(availableData.indicatorId, indicatorId))}))`,
        scope === 'all-data' ? undefined : eq(area.isCurrent, true),
        scope === 'all-data' ? undefined : isNotNull(areaType.displayGroup),
        displayGroup ? eq(areaType.displayGroup, displayGroup) : undefined,
        escaped ? or(ilike(area.name, `%${escaped}%`), ilike(area.code, escaped)) : undefined,
        // The series read model has a row for every area with published observations. A series
        // with a ranking observation has a value. The value can also sit in a series that is not
        // the headline, such as a breakdown when the total is suppressed, so only an area whose
        // series have no value reads its observations.
        exists(
          db
            .select({ one: sql`1` })
            .from(observationSeries)
            .where(
              and(
                eq(observationSeries.indicatorId, indicatorId),
                eq(observationSeries.areaId, area.id),
                scope === 'all-data'
                  ? undefined
                  : or(
                      isNotNull(observationSeries.rankingObservationId),
                      exists(
                        db
                          .select({ one: sql`1` })
                          .from(observation)
                          .where(
                            and(
                              eq(observation.indicatorId, indicatorId),
                              eq(observation.areaId, area.id),
                              isNotNull(observation.value),
                            ),
                          ),
                      ),
                    ),
              ),
            ),
        ),
      ),
    )
    .as('indicator_areas');
  const rows = await db
    .select()
    .from(ranked)
    .where(limit === undefined ? undefined : lte(ranked.rank, limit))
    .orderBy(asc(ranked.displayOrder), asc(ranked.name), asc(ranked.code));
  const groups = new Map<string, AreaWithParent[]>();
  for (const row of rows) {
    const areas = groups.get(row.displayGroup) ?? [];
    areas.push(
      parentType
        ? { code: row.code, name: row.name, parent: row.parent }
        : { code: row.code, name: row.name },
    );
    groups.set(row.displayGroup, areas);
  }
  return [...groups].map(([displayGroup, areas]) => ({ displayGroup, areas }));
}

/** The user-facing geography levels in display order, straight from area_type. */
export async function listDisplayGroups(db: DatabaseReader, views: ViewSet): Promise<string[]> {
  const { areaType } = views;
  const rows = await db
    .selectDistinct({ name: areaType.displayGroup, order: areaType.displayOrder })
    .from(areaType)
    .where(isNotNull(areaType.displayGroup))
    .orderBy(asc(areaType.displayOrder));
  return rows.flatMap(({ name }) => (name === null ? [] : [name]));
}

/** Current areas across every type of one display group, ordered by name and code. */
export async function listAreasByGroup(
  db: DatabaseReader,
  views: ViewSet,
  displayGroup: string,
  limit?: number,
): Promise<AreaSummary[]> {
  const { area, areaType } = views;
  const query = db
    .select({ code: area.code, name: area.name })
    .from(area)
    .innerJoin(areaType, eq(area.areaTypeId, areaType.id))
    .where(and(eq(areaType.displayGroup, displayGroup), eq(area.isCurrent, true)))
    .orderBy(asc(area.name), asc(area.code));
  return limit === undefined ? query : query.limit(limit);
}

/** Bounded previews for several display groups in one repository query. */
export async function listAreasByGroups(
  db: DatabaseReader,
  views: ViewSet,
  displayGroups: string[],
  limit?: number,
): Promise<{ displayGroup: string; areas: AreaSummary[] }[]> {
  const { area, areaType } = views;
  if (displayGroups.length === 0) return [];
  const ranked = db
    .select({
      displayGroup: areaType.displayGroup,
      code: area.code,
      name: area.name,
      rank: sql<number>`row_number() over (partition by ${areaType.displayGroup} order by ${area.name}, ${area.code})`.as(
        'rank',
      ),
    })
    .from(area)
    .innerJoin(areaType, eq(area.areaTypeId, areaType.id))
    .where(and(inArray(areaType.displayGroup, displayGroups), eq(area.isCurrent, true)))
    .as('ranked_areas');
  const rows = await db
    .select({ displayGroup: ranked.displayGroup, code: ranked.code, name: ranked.name })
    .from(ranked)
    .where(limit === undefined ? undefined : lte(ranked.rank, limit))
    .orderBy(asc(ranked.displayGroup), asc(ranked.name), asc(ranked.code));
  const groups = new Map(displayGroups.map((displayGroup) => [displayGroup, [] as AreaSummary[]]));
  for (const row of rows) {
    if (row.displayGroup) groups.get(row.displayGroup)?.push({ code: row.code, name: row.name });
  }
  return [...groups].map(([displayGroup, areas]) => ({ displayGroup, areas }));
}

export interface AreaParent {
  code: string;
  parentCode: string;
  parentName: string;
}

/** Current areas of one area type, ordered by name. */
export async function listAreasByType(
  db: DatabaseReader,
  views: ViewSet,
  areaTypeName: string,
): Promise<AreaSummary[]> {
  const { area, areaType } = views;
  return db
    .select({ code: area.code, name: area.name })
    .from(area)
    .innerJoin(areaType, eq(area.areaTypeId, areaType.id))
    .where(and(eq(areaType.name, areaTypeName), eq(area.isCurrent, true)))
    .orderBy(asc(area.name));
}

export interface AreaLookup {
  code: string;
  name: string;
  areaType: string;
  displayGroup: string | null;
  benchmarks?: {
    deprivation: AreaDeprivation[];
    neighbours: string[];
    combinedAuthority: AreaSummary | null;
  };
}

export async function findPostcodeAreas(
  db: DatabaseReader,
  views: ViewSet,
  postcode: string,
): Promise<AreaLookup[]> {
  const { postcodeArea, area, areaType, areaRelationship } = views;
  const key = postcode.replaceAll(' ', '').toUpperCase();
  // Some statistical regions are linked only through councils. UNION also stops self-links.
  const rows = await db.execute<Omit<AreaLookup, 'benchmarks'>>(sql`
    WITH RECURSIVE membership(id) AS (
      SELECT unnest(array[msoa_area_id, icb_area_id])
      FROM ${postcodeArea} WHERE postcode = ${key}
      UNION
      SELECT r.parent_area_id FROM membership m
      JOIN ${area} child ON child.id = m.id AND child.is_current
      JOIN ${areaRelationship} r ON r.child_area_id = m.id AND r.valid_to IS NULL
    )
    SELECT a.code, a.name, t.name AS "areaType", t.display_group AS "displayGroup"
    FROM membership m
    JOIN ${area} a ON a.id = m.id AND a.is_current
    JOIN ${areaType} t ON t.id = a.area_type_id
    WHERE a.code = ${ENGLAND_CODE} OR t.display_group IS NOT NULL
    ORDER BY t.display_order, a.code
  `);
  return [...rows];
}

/** The given areas with their types, for resolving a selection without the full catalogue. */
export async function listAreasByCodes(
  db: DatabaseReader,
  views: ViewSet,
  codes: string[],
  includeBenchmarks = false,
): Promise<AreaLookup[]> {
  const {
    area,
    areaType,
    areaCategory,
    areaNeighbour,
    areaRelationship,
    dimensionType,
    dimensionValue,
  } = views;
  if (codes.length === 0) {
    return [];
  }
  return db
    .select({
      code: area.code,
      name: area.name,
      areaType: areaType.name,
      displayGroup: areaType.displayGroup,
      ...(includeBenchmarks
        ? {
            benchmarks: sql<NonNullable<AreaLookup['benchmarks']>>`json_build_object(
              'deprivation', coalesce((
                select json_agg(json_build_object(
                  'code', ${area.code},
                  'scheme', ${dimensionType.classificationScheme},
                  'tier', case when ${dimensionType.name} like 'County & UA %' then 'upper' else 'lower' end,
                  'dimensionTypeId', ${dimensionType.id},
                  'dimensionValueId', ${dimensionValue.id},
                  'decile', ${dimensionValue.code}::int
                ) order by ${dimensionType.name})
                from ${areaCategory}
                join ${dimensionValue} on ${dimensionValue.id} = ${areaCategory.dimensionValueId}
                join ${dimensionType} on ${dimensionType.id} = ${dimensionValue.dimensionTypeId}
                where ${areaCategory.areaId} = ${area.id}
                  and ${inArray(dimensionType.name, deprivationTypes)}
              ), '[]'::json),
              'neighbours', coalesce((
                select json_agg(neighbour.code order by ${areaNeighbour.position})
                from ${areaNeighbour}
                join ${area} neighbour on neighbour.id = ${areaNeighbour.neighbourAreaId}
                where ${areaNeighbour.areaId} = ${area.id}
                  and ${areaNeighbour.scheme} = ${NEIGHBOUR_MODEL}
                  and neighbour.is_current
              ), '[]'::json),
              'combinedAuthority', (
                select json_build_object('code', parent.code, 'name', parent.name)
                from ${areaRelationship}
                join ${area} parent on parent.id = ${areaRelationship.parentAreaId}
                join ${areaType} parent_type on parent_type.id = parent.area_type_id
                where ${areaRelationship.childAreaId} = ${area.id}
                  and ${areaRelationship.validTo} is null
                  and parent.is_current
                  and parent_type.name = 'Combined authorities'
                order by parent.code
                limit 1
              )
            )`,
          }
        : {}),
    })
    .from(area)
    .innerJoin(areaType, eq(area.areaTypeId, areaType.id))
    .where(and(inArray(area.code, codes), eq(area.isCurrent, true)))
    .orderBy(asc(area.name));
}

/** Case-insensitive search over current areas of displayed types, matching name or code. */
export async function searchAreas(
  db: DatabaseReader,
  views: ViewSet,
  query: string,
  limit: number,
): Promise<AreaLookup[]> {
  const { area, areaType } = views;
  const escaped = escapeLike(query);
  return db
    .select({
      code: area.code,
      name: area.name,
      areaType: areaType.name,
      displayGroup: areaType.displayGroup,
    })
    .from(area)
    .innerJoin(areaType, and(eq(area.areaTypeId, areaType.id), isNotNull(areaType.displayGroup)))
    .where(
      and(
        eq(area.isCurrent, true),
        or(ilike(area.name, `%${escaped}%`), ilike(area.code, escaped)),
      ),
    )
    .orderBy(sql`position(lower(${query}) in lower(${area.name}))`, asc(area.name))
    .limit(limit);
}

/** The statistical neighbours of each given current area that has any, most similar first. */
export async function listAreaNeighbours(
  db: DatabaseReader,
  views: ViewSet,
  codes: string[],
): Promise<AreaNeighbours[]> {
  const { area, areaNeighbour } = views;
  if (codes.length === 0) {
    return [];
  }
  // A subquery rather than alias(): drizzle's table alias cannot carry a view's columns.
  const anchor = db.select().from(area).as('anchor');
  return db
    .select({
      code: anchor.code,
      neighbours: sql<string[]>`json_agg(${area.code} order by ${areaNeighbour.position})`,
    })
    .from(areaNeighbour)
    .innerJoin(
      anchor,
      and(
        eq(areaNeighbour.areaId, anchor.id),
        inArray(anchor.code, codes),
        eq(anchor.isCurrent, true),
      ),
    )
    .innerJoin(area, and(eq(areaNeighbour.neighbourAreaId, area.id), eq(area.isCurrent, true)))
    .where(eq(areaNeighbour.scheme, NEIGHBOUR_MODEL))
    .groupBy(anchor.code)
    .orderBy(asc(anchor.code));
}

interface AreaDeprivation {
  code: string;
  scheme: 'IMD2025' | 'IMD2019';
  tier: 'upper' | 'lower';
  dimensionTypeId: string;
  dimensionValueId: string;
  decile: number;
}

const deprivationTypes = [
  'County & UA deprivation deciles in England (IMD2025, 4/23 geography)',
  'County & UA deprivation deciles in England (IMD2019, 4/23 geography)',
  'District & UA deprivation deciles in England (IMD2025, 4/23 geography)',
  'District & UA deprivation deciles in England (IMD2019, 4/23 geography)',
];

/** Each given area's current parent of one area type, e.g. a council's statistical region. */
export async function listAreaParents(
  db: DatabaseReader,
  views: ViewSet,
  childCodes: string[],
  parentTypeName: string,
): Promise<AreaParent[]> {
  const { area, areaRelationship, areaType } = views;
  if (childCodes.length === 0) {
    return [];
  }
  // A subquery rather than alias(): drizzle's table alias cannot carry a view's columns.
  const parent = db.select().from(area).as('parent');
  return db
    .select({ code: area.code, parentCode: parent.code, parentName: parent.name })
    .from(areaRelationship)
    .innerJoin(area, and(eq(areaRelationship.childAreaId, area.id), inArray(area.code, childCodes)))
    .innerJoin(parent, eq(areaRelationship.parentAreaId, parent.id))
    .innerJoin(areaType, and(eq(parent.areaTypeId, areaType.id), eq(areaType.name, parentTypeName)))
    .where(
      and(isNull(areaRelationship.validTo), eq(area.isCurrent, true), eq(parent.isCurrent, true)),
    )
    .orderBy(asc(area.code));
}
