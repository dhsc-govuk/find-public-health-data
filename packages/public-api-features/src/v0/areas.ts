import { z } from '@fphd/config/zod';
import {
  type AreaLevelRow,
  type AreaRow,
  ENGLAND_CODE,
  NEIGHBOUR_MODEL,
  type Repositories,
} from '@fphd/db';
import { SLUG_PATTERN } from '@fphd/utils/slug';
import { Router } from 'express';
import { partialDateParam, startOf, today } from './dates.ts';
import { slugQuery } from './groups.ts';
import {
  listItems,
  listParam,
  negotiate,
  notModified,
  parseQuery,
  searchParam,
  sendInvalid,
  sendJson,
  sendProblem,
  sendTable,
  withSlugs,
} from './http.ts';

export interface AreaRef {
  code: string;
  name: string;
  type: string;
  validFrom: string | null;
  validTo: string | null;
}

export const AREA_COLUMNS = ['code', 'name', 'type', 'validFrom', 'validTo', 'parents'] as const;
export const AREA_TYPE_COLUMNS = ['slug', 'name', 'hierarchy', 'parentTypes'] as const;

// GSS and NHS codes are letters and digits, but Fingertips gives some areas, such as laboratories
// and area classification groups, codes with other characters URLs leave unencoded.
export const AREA_CODE_PATTERN = /^[A-Za-z0-9._~-]{1,100}$/;

export function toAreaRef({ code, name, level, validFrom, validTo }: AreaRow): AreaRef {
  return { code, name, type: level, validFrom, validTo };
}

function byName(rows: readonly AreaRow[]): AreaRow[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}

/** Areas that match search text, best first: by code, then by the start of the name. */
export function bySearchRank(rows: readonly AreaRow[], q: string): AreaRow[] {
  const text = q.trim().toLowerCase();
  const rank = ({ code, name }: AreaRow) =>
    code.toLowerCase() === text
      ? 0
      : code.toLowerCase().startsWith(text)
        ? 1
        : name.toLowerCase().startsWith(text)
          ? 2
          : 3;
  return byName(rows).sort((a, b) => rank(a) - rank(b));
}

/**
 * Each area's parents: the areas of the levels its own level lists, in that order. Every English
 * area is in England, though not every one is linked to it.
 */
export async function parentsOf(
  areas: Repositories['areas'],
  rows: readonly AreaRow[],
  levels?: readonly AreaLevelRow[],
): Promise<Map<string, AreaRef[]>> {
  if (rows.length === 0) return new Map();
  const parentLevels = new Map(
    (levels ?? (await areas.listLevels())).map(({ slug, parentLevels }) => [slug, parentLevels]),
  );
  const ancestors = Map.groupBy(
    await areas.listAncestors(rows.map(({ code }) => code)),
    ({ childCode }) => childCode,
  );
  const needsEngland = rows.some(
    ({ code, level }) =>
      parentLevels.get(level)?.includes('england') &&
      !ancestors.get(code)?.some((parent) => parent.code === ENGLAND_CODE),
  );
  const [england] = needsEngland ? await areas.find({ codes: [ENGLAND_CODE] }) : [];

  return new Map(
    rows.map(({ code, level }) => {
      const levels = parentLevels.get(level) ?? [];
      const found = (ancestors.get(code) ?? []).map(toAreaRef);
      if (england && levels.includes('england') && !found.some((p) => p.code === ENGLAND_CODE)) {
        found.push(toAreaRef(england));
      }
      return [code, levels.flatMap((type) => found.filter((parent) => parent.type === type))];
    }),
  );
}

/**
 * An area's statistical neighbours, most similar first. An area of a type with no neighbour model
 * has none, and no model.
 */
async function statisticalNeighbours(
  areas: Repositories['areas'],
  code: string,
): Promise<{ model: string | null; areas: AreaRef[] }> {
  const [found] = await areas.listNeighbours([code]);
  if (found === undefined || found.neighbours.length === 0) return { model: null, areas: [] };
  const byCode = new Map(
    (await areas.find({ codes: found.neighbours })).map((row) => [row.code, toAreaRef(row)]),
  );
  return {
    model: NEIGHBOUR_MODEL,
    areas: found.neighbours.flatMap((neighbour) => byCode.get(neighbour) ?? []),
  };
}

export const areaQuery = {
  area: listParam(AREA_CODE_PATTERN, 'area codes'),
  areaType: z.string().regex(SLUG_PATTERN, 'must be an area type slug').optional(),
  parent: z.string().regex(AREA_CODE_PATTERN, 'must be an area code').optional(),
  boundaries: partialDateParam('2021 or 2021-04'),
};

export function areasRouter(
  areas: Repositories['areas'],
  reference: Repositories['reference'],
): Router {
  const router = Router();

  router.get('/v0/area-types', async (request, response) => {
    const query = parseQuery(request, response, slugQuery);
    if (query === undefined) return;
    const format = negotiate(request, response, ['csv', 'json']);
    if (format === undefined) return;
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const levels = await areas.listLevels();
    sendTable(
      response,
      format,
      AREA_TYPE_COLUMNS,
      withSlugs(
        levels.map(({ slug, name, hierarchy, parentLevels }) => ({
          slug,
          name,
          hierarchy,
          parentTypes: parentLevels,
        })),
        query.slug,
      ),
    );
  });

  router.get('/v0/areas', async (request, response) => {
    const query = parseQuery(request, response, {
      ...areaQuery,
      indicator: listParam(/^\d{1,9}$/, 'indicator short ids of up to nine digits'),
      q: searchParam(2),
    });
    if (query === undefined) return;
    if (query.area !== undefined && query.areaType !== undefined) {
      sendInvalid(response, [{ name: 'areaType', reason: 'cannot be used with area' }]);
      return;
    }
    const needAreaType = (['parent', 'boundaries'] as const).filter(
      (name) => query[name] !== undefined && query.areaType === undefined,
    );
    if (needAreaType.length > 0) {
      sendInvalid(
        response,
        needAreaType.map((name) => ({ name, reason: 'needs area_type' })),
      );
      return;
    }
    const format = negotiate(request, response, ['csv', 'json']);
    if (format === undefined) return;

    const levels = query.areaType === undefined ? undefined : await areas.listLevels();
    if (levels !== undefined) {
      if (!levels.some(({ slug }) => slug === query.areaType)) {
        sendInvalid(response, [{ name: 'areaType', reason: 'no area type has that slug' }]);
        return;
      }
    }
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const codes = listItems(query.area);
    const shortIds = listItems(query.indicator)?.map(Number);
    // With indicators, a level's areas are taken at the latest boundaries they have data for.
    const boundaries =
      query.boundaries !== undefined
        ? startOf(query.boundaries)
        : shortIds !== undefined && query.areaType !== undefined
          ? ((await areas.findLatestBoundaries(query.areaType, shortIds)) ?? today())
          : today();
    const rows = await areas.find({
      ...(shortIds === undefined ? {} : { shortIds }),
      ...(codes === undefined ? {} : { codes }),
      ...(query.areaType === undefined ? {} : { level: query.areaType }),
      ...(query.parent === undefined ? {} : { parent: query.parent }),
      ...(query.q === undefined ? {} : { search: query.q }),
      // Codes name areas whatever their boundaries. Otherwise, areas as they stand.
      ...(codes === undefined ? { on: boundaries } : {}),
    });

    const ordered = query.q === undefined ? byName(rows) : bySearchRank(rows, query.q);
    const parents = await parentsOf(areas, ordered, levels);
    sendTable(
      response,
      format,
      AREA_COLUMNS,
      ordered.map((row) => ({ ...toAreaRef(row), parents: parents.get(row.code) ?? [] })),
    );
  });

  router.get('/v0/areas/:code', async (request, response) => {
    if (parseQuery(request, response, {}) === undefined) return;
    const format = negotiate(request, response, ['json']);
    if (format === undefined) return;
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const { code } = request.params;
    const [area] = AREA_CODE_PATTERN.test(code) ? await areas.find({ codes: [code] }) : [];
    if (!area) {
      sendProblem(response, 404, 'not_found', `No area has the code '${code}'.`);
      return;
    }

    sendJson(response, {
      ...toAreaRef(area),
      parents: (await parentsOf(areas, [area])).get(area.code) ?? [],
      statisticalNeighbours: await statisticalNeighbours(areas, area.code),
    });
  });

  return router;
}
