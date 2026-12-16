import { type SQL, sql } from 'drizzle-orm';

import type { DatabaseReader } from './client.ts';

export type AreaLevelRow = {
  slug: string;
  name: string;
  hierarchy: 'administrative' | 'nhs' | null;
  parentLevels: string[];
};

/** The area levels that published data covers, in display order. */
export async function listAreaLevels(db: DatabaseReader): Promise<AreaLevelRow[]> {
  const rows = await db.execute<AreaLevelRow>(sql`
    SELECT l.slug, l.name, l.hierarchy, l.parent_levels AS "parentLevels"
    FROM published.area_level l
    WHERE EXISTS (
      SELECT 1 FROM published.available_data d WHERE d.area_type_id = ANY(l.area_type_ids)
    )
    ORDER BY l.display_order
  `);
  return [...rows];
}

export type AreaRow = {
  code: string;
  name: string;
  level: string;
  validFrom: string | null;
  validTo: string | null;
};

export interface AreaFilters {
  codes?: readonly string[];
  /** A level's slug: every area of the level valid on `on`. */
  level?: string;
  /** An area's code, or several: only areas within any of them. */
  parent?: string | readonly string[];
  /** The date boundaries are taken at, as an ISO date. Areas named by code are found whatever it is. */
  on?: string;
  /** Search text: every word in the area's name, or the start of its code, ignoring case. */
  search?: string;
  /** Only areas with data for any of these indicators, by short id. */
  shortIds?: readonly number[];
}

/**
 * The most recent boundaries a level's areas with data for any of the indicators took effect,
 * or null if the level has none: the date the API takes the level's areas at for them.
 */
export async function findLatestBoundaries(
  db: DatabaseReader,
  level: string,
  shortIds: readonly number[],
): Promise<string | null> {
  const [row] = await db.execute<{ date: string | null }>(sql`
    SELECT max(a.valid_from)::text AS date
    FROM published.area a
    JOIN published.area_level l ON a.area_type_id = ANY(l.area_type_ids)
    WHERE l.slug = ${level}
      AND ${withDataFor(shortIds)}
  `);
  return row?.date ?? null;
}

function withDataFor(shortIds: readonly number[]) {
  return sql`EXISTS (
    SELECT 1 FROM published.observation o
    JOIN published.indicator i ON i.id = o.indicator_id
    WHERE o.area_id = a.id AND i.short_id = ANY(${`{${shortIds.join(',')}}`}::int[])
  )`;
}

/** The England area, which is the parent of every English area whether or not a link says so. */
export const ENGLAND_CODE = 'E92000001';

function codesArray(codes: readonly string[]): string {
  return `{${codes.map((code) => `"${code.replaceAll('"', '')}"`).join(',')}}`;
}

/**
 * Areas the public API names. An area in two levels, as a unitary authority is, takes the level
 * asked for, or else the first by display order. An area with no known start, as an NHS
 * organisation has, counts as valid on any date before its end. An area with no known end counts
 * as valid today only if Fingertips marks it current, so a closed GP practice isn't listed with
 * today's, but is with any earlier date's.
 */
export async function findAreas(db: DatabaseReader, filters: AreaFilters): Promise<AreaRow[]> {
  const conditions: SQL[] = [sql`true`];
  if (filters.on !== undefined) {
    conditions.push(
      sql`(a.valid_from IS NULL OR a.valid_from <= ${filters.on}::date)`,
      sql`(a.valid_to >= ${filters.on}::date
        OR (a.valid_to IS NULL AND (a.is_current OR ${filters.on}::date < current_date)))`,
    );
  }
  if (filters.codes !== undefined) {
    conditions.push(sql`a.code = ANY(${codesArray(filters.codes)}::text[])`);
  }
  if (filters.level !== undefined) conditions.push(sql`l.slug = ${filters.level}`);
  if (filters.shortIds !== undefined) conditions.push(withDataFor(filters.shortIds));
  if (filters.search !== undefined) {
    const like = (text: string) => text.replace(/[\\%_]/g, '\\$&');
    const words = filters.search.trim().split(/\s+/);
    conditions.push(sql`(
      ${sql.join(
        words.map((word) => sql`a.name ILIKE ${`%${like(word)}%`}`),
        sql` AND `,
      )}
      OR a.code ILIKE ${`${like(filters.search.trim())}%`}
    )`);
  }
  const parents = typeof filters.parent === 'string' ? [filters.parent] : filters.parent;
  if (parents !== undefined && !parents.includes(ENGLAND_CODE)) {
    conditions.push(sql`a.id IN (
      WITH RECURSIVE descendant(id) AS (
        SELECT r.child_area_id FROM published.area_relationship r
        JOIN published.area p ON p.id = r.parent_area_id
        WHERE p.code = ANY(${codesArray(parents)}::text[])
        UNION
        SELECT r.child_area_id FROM published.area_relationship r
        JOIN descendant d ON d.id = r.parent_area_id
      )
      SELECT id FROM descendant
    )`);
  }

  const rows = await db.execute<AreaRow>(sql`
    SELECT DISTINCT ON (a.code)
      a.code,
      a.name,
      l.slug AS level,
      a.valid_from::text AS "validFrom",
      a.valid_to::text AS "validTo"
    FROM published.area a
    JOIN published.area_level l ON a.area_type_id = ANY(l.area_type_ids)
    WHERE ${sql.join(conditions, sql` AND `)}
    ORDER BY a.code, l.display_order
  `);
  return [...rows];
}

export type AreaParentRow = AreaRow & { childCode: string; depth: number };

/**
 * Every area above each of the areas, nearest first, with England last. An ancestor in two levels,
 * as a unitary authority is, comes once for each, so a caller can pick the level it needs.
 */
export async function listAreaAncestors(
  db: DatabaseReader,
  codes: readonly string[],
): Promise<AreaParentRow[]> {
  const rows = await db.execute<AreaParentRow>(sql`
    WITH RECURSIVE ancestor(child_code, id, depth) AS (
      SELECT c.code, r.parent_area_id, 1 FROM published.area_relationship r
      JOIN published.area c ON c.id = r.child_area_id
      WHERE c.code = ANY(${codesArray(codes)}::text[]) AND r.parent_area_id <> c.id
      UNION
      SELECT a.child_code, r.parent_area_id, a.depth + 1 FROM published.area_relationship r
      JOIN ancestor a ON a.id = r.child_area_id
      WHERE a.depth < 10 AND r.parent_area_id <> r.child_area_id
    )
    SELECT DISTINCT ON (a.child_code, p.code, l.slug)
      a.child_code AS "childCode",
      p.code,
      p.name,
      l.slug AS level,
      p.valid_from::text AS "validFrom",
      p.valid_to::text AS "validTo",
      min(a.depth) OVER (PARTITION BY a.child_code, p.code) AS depth
    FROM ancestor a
    JOIN published.area p ON p.id = a.id
    JOIN published.area_level l ON p.area_type_id = ANY(l.area_type_ids)
    WHERE p.code <> a.child_code
    ORDER BY a.child_code, p.code, l.slug
  `);
  return [...rows].sort(
    (a, b) =>
      a.childCode.localeCompare(b.childCode) ||
      Number(a.code === ENGLAND_CODE) - Number(b.code === ENGLAND_CODE) ||
      a.depth - b.depth,
  );
}
