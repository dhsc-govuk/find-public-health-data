import {
  areaLookupListSchema,
  areaNeighbourListSchema,
  areaParentListSchema,
  indicatorsOfInterestSchema,
  topicTrendSummarySchema,
} from '@fphd/public-api-features/contract';
import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import type { ApiClient } from '@fphd/web-server/api-client';
import { loadAreaData } from '../indicator/area-data.ts';
import { areaTypeLabel, type publicCouncilTier } from './groups.ts';
import { populationIndicator, populationModel } from './population-model.ts';
import { sectionFailure } from './section-failure.ts';

type CouncilTier = ReturnType<typeof publicCouncilTier>;

async function loadPopulation(api: ApiClient, code: string) {
  const type = areaTypeLabel(code);
  const parentType = type === 'Integrated care board' ? 'NHS regions' : 'Regions (statistical)';
  const [region] =
    code === ENGLAND_AREA_CODE || type === 'Statistical region' || type === 'NHS region'
      ? []
      : await api.get(
          `/api/areas/parents?areaCode=${code}&parentType=${encodeURIComponent(parentType)}`,
          areaParentListSchema,
        );
  const codes = new Set([code, ENGLAND_AREA_CODE]);
  if (region) codes.add(region.parentCode);
  try {
    return populationModel(
      await loadAreaData(api, populationIndicator(code).id, [...codes]),
      code,
      region?.parentCode,
    );
  } catch (error) {
    if (error instanceof Response && error.status === 404) return null;
    throw error;
  }
}

/** The neighbours most similar first. Only upper-tier councils have any. */
async function loadNeighbours(api: ApiClient, code: string, council: CouncilTier) {
  if (council !== 'upper') return [];
  const [found] = await api.get(`/api/areas/neighbours?areaCode=${code}`, areaNeighbourListSchema);
  if (!found?.neighbours.length) return [];
  const areas = await api.get(
    `/api/areas/lookup?${found.neighbours.map((neighbour) => `areaCode=${neighbour}`).join('&')}`,
    areaLookupListSchema,
  );
  const names = new Map(areas.map((area) => [area.code, area.name]));
  return found.neighbours.flatMap((neighbour) => {
    const name = names.get(neighbour);
    return name ? [{ code: neighbour, name }] : [];
  });
}

export async function loadOverview(
  api: ApiClient,
  code: string,
  council: CouncilTier,
  signal?: AbortSignal,
) {
  const failed = (error: unknown) => sectionFailure(error, signal);
  const tier = council ? `&tier=${council}` : '';
  const [trends, interest, population, neighbours] = await Promise.all([
    api.get(`/api/areas/trends?areaCode=${code}`, topicTrendSummarySchema).catch(failed),
    code === ENGLAND_AREA_CODE
      ? null
      : api
          .get(
            `/api/areas/indicators-of-interest?areaCode=${code}${tier}`,
            indicatorsOfInterestSchema,
          )
          .catch(failed),
    loadPopulation(api, code).catch(failed),
    loadNeighbours(api, code, council).catch(failed),
  ]);
  return { trends, interest, population, neighbours };
}

export type GeographyOverview = Awaited<ReturnType<typeof loadOverview>>;
