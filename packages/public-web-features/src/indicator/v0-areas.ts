import {
  type AreaWithParent,
  MAX_AREA_CODES_PER_REQUEST,
} from '@fphd/public-api-features/contract';
import {
  type V0AreaRef,
  type V0AreaSummary,
  v0AreaDetailSchema,
  v0AreaListSchema,
  v0AreaTypeListSchema,
  v0IndicatorSchema,
} from '@fphd/public-api-features/v0/contract';
import { type ApiClient, apiPath } from '@fphd/web-server/api-client';

import { loadInBatches } from './batches.ts';

/**
 * The v0 area types behind each display group the page offers, in the order the page lists them.
 * The page groups areas as the interim API's display groups do, and its addresses name them, so
 * shared links keep working.
 */
export const DISPLAY_GROUP_AREA_TYPES: Readonly<Record<string, readonly string[]>> = {
  'Local authorities': ['counties-and-unitary-authorities', 'districts-and-unitary-authorities'],
  'Statistical regions': ['regions'],
  'NHS regions': ['nhs-regions'],
  'Integrated care boards': ['icbs'],
  'Middle-layer super output areas': ['msoas'],
};

/** The display group of each v0 area type the page offers. */
export const DISPLAY_GROUP_OF: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(DISPLAY_GROUP_AREA_TYPES).flatMap(([group, types]) =>
    types.map((type) => [type, group]),
  ),
);

/** The v0 area type of each parent type the page groups areas under. */
const PARENT_AREA_TYPES: Readonly<Record<string, string>> = {
  'NHS regions': 'nhs-regions',
  'Regions (statistical)': 'regions',
};

export interface AreaDisplayGroup {
  displayGroup: string;
  areas: AreaWithParent[];
}

export interface IndicatorAreaFilters {
  /** Only this display group. Without one, every group the indicator has data for. */
  displayGroup?: string;
  /** The first so many areas of each group, by name. */
  limit?: number;
  /** Each area's parent of this type, such as `Regions (statistical)`. */
  parentType?: string;
  /** Only areas whose name has these words, or whose code starts with them. */
  search?: string;
}

// Spaces and punctuation are ignored, as the database's collation ignores them, so the page keeps
// the order it has always listed areas in: Eastbourne before East Cambridgeshire.
const names = new Intl.Collator('en-GB', { ignorePunctuation: true });

function byName(a: V0AreaRef, b: V0AreaRef): number {
  return names.compare(a.name, b.name) || a.code.localeCompare(b.code);
}

/** The display groups an indicator has data for, in the order the page lists them. */
export async function indicatorDisplayGroups(api: ApiClient, shortId: number): Promise<string[]> {
  const { areaTypes } = await api.get(
    apiPath`/v0/indicators/${String(shortId)}`,
    v0IndicatorSchema,
  );
  const slugs = new Set(areaTypes.map(({ slug }) => slug));
  return Object.entries(DISPLAY_GROUP_AREA_TYPES)
    .filter(([, types]) => types.some((type) => slugs.has(type)))
    .map(([group]) => group);
}

/**
 * The areas an indicator has data for, by display group, as the page lists them: each group's
 * areas at the latest boundaries the indicator has data for, by name. A group with no areas is
 * left out. With `parentType`, each area names its parent of that type, or null.
 */
export async function loadIndicatorAreas(
  api: ApiClient,
  shortId: number,
  { displayGroup, limit, parentType, search }: IndicatorAreaFilters = {},
): Promise<AreaDisplayGroup[]> {
  // v0 refuses search text of one character.
  if (search !== undefined && search.trim().length < 2) return [];
  const groups =
    displayGroup === undefined
      ? await indicatorDisplayGroups(api, shortId)
      : Object.hasOwn(DISPLAY_GROUP_AREA_TYPES, displayGroup)
        ? [displayGroup]
        : [];
  const parentSlug = parentType === undefined ? undefined : PARENT_AREA_TYPES[parentType];

  const answers = await Promise.all(
    groups.map(async (group) => {
      const found = new Map<string, V0AreaSummary>();
      const lists = await Promise.all(
        (DISPLAY_GROUP_AREA_TYPES[group] ?? []).map((type) =>
          api.get(
            `/v0/areas?indicator=${shortId}&area_type=${type}${search === undefined ? '' : `&q=${encodeURIComponent(search.trim())}`}`,
            v0AreaListSchema,
          ),
        ),
      );
      for (const area of lists.flat()) found.set(area.code, area);
      const areas = [...found.values()]
        .sort(byName)
        .slice(0, limit)
        .map(({ code, name, parents }) => {
          if (parentType === undefined) return { code, name };
          const parent = parents.find(({ type }) => type === parentSlug);
          return { code, name, parent: parent ? { code: parent.code, name: parent.name } : null };
        });
      return { displayGroup: group, areas };
    }),
  );
  return answers.filter(({ areas }) => areas.length > 0);
}

/**
 * Each area's statistical neighbours, most similar first, from its own v0 detail. An area v0
 * doesn't know has none.
 */
export async function loadNeighbours(
  api: ApiClient,
  codes: readonly string[],
): Promise<{ code: string; neighbours: string[] }[]> {
  return loadInBatches(codes, async (code) => ({
    code,
    neighbours: await api
      .get(apiPath`/v0/areas/${code}`, v0AreaDetailSchema)
      .then(({ statisticalNeighbours }) => statisticalNeighbours.areas.map((area) => area.code))
      .catch((error: unknown) => {
        if (error instanceof Response && error.status === 404) return [];
        throw error;
      }),
  }));
}

export interface AreaByCode {
  code: string;
  name: string;
  /** The display group the page files the area under, or else its area type's name. */
  level: string;
  /** The statistical region the area is in, or null for one with none, such as England. */
  region: { code: string; name: string } | null;
}

/**
 * The areas with these codes, in the order given, whatever their boundaries. A code v0 doesn't
 * know is left out.
 */
export async function loadAreasByCode(
  api: ApiClient,
  codes: readonly string[],
): Promise<AreaByCode[]> {
  const batches = Array.from(
    { length: Math.ceil(codes.length / MAX_AREA_CODES_PER_REQUEST) },
    (_, index) =>
      codes.slice(index * MAX_AREA_CODES_PER_REQUEST, (index + 1) * MAX_AREA_CODES_PER_REQUEST),
  );
  const areas = (
    await loadInBatches(batches, (batch) =>
      api.get(
        `/v0/areas?area=${batch.map((code) => encodeURIComponent(code)).join(',')}`,
        v0AreaListSchema,
      ),
    )
  ).flat();
  const otherTypes = [...new Set(areas.map(({ type }) => type))].filter(
    (type) => DISPLAY_GROUP_OF[type] === undefined,
  );
  const typeNames = new Map(
    otherTypes.length === 0
      ? []
      : (await api.get(`/v0/area-types?slug=${otherTypes.join(',')}`, v0AreaTypeListSchema)).map(
          ({ slug, name }) => [slug, name],
        ),
  );
  const byCode = new Map(areas.map((area) => [area.code, area]));
  return codes.flatMap((code) => {
    const area = byCode.get(code);
    if (area === undefined) return [];
    const region = area.parents.find(({ type }) => type === 'regions');
    return [
      {
        code,
        name: area.name,
        level: DISPLAY_GROUP_OF[area.type] ?? typeNames.get(area.type) ?? area.type,
        region: region === undefined ? null : { code: region.code, name: region.name },
      },
    ];
  });
}
