import {
  type AreaLookup,
  areaLookupListSchema,
  areaParentListSchema,
  indicatorSearchResultSchema,
  MAX_INDICATOR_QUERY_LENGTH,
  queryText,
} from '@fphd/public-api-features/contract';
import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import type { ApiClient } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { pageSearch } from '@fphd/web-server/page-url';
import { searchPageSizeContext } from '@fphd/web-server/search-page-size-context';
import { type LoaderFunctionArgs, redirect } from 'react-router';
import { loadAreaData } from '../indicator/area-data.ts';
import { loadInBatches } from '../indicator/batches.ts';
import { loadIndicatorTableData, type SelectedIndicator } from '../indicator/loader.ts';
import { searchPageNumber } from '../search/pagination.ts';
import { sharedLoaderArgs, withTopicRanges } from '../topic/loader.ts';
import { topicDataTableModel } from '../topic/table-models.ts';
import { areaTypeLabel, publicCouncilTier, publicGeographyLevels } from './groups.ts';
import { geographyHref } from './links.ts';
import { populationIndicator, populationModel } from './population-model.ts';

function describeArea({ code, name, displayGroup }: AreaLookup, tier: string | null) {
  const council = publicCouncilTier(code, tier === 'lower' ? 'lower' : 'upper');
  const label = areaTypeLabel(code);
  if (
    code !== ENGLAND_AREA_CODE &&
    (!displayGroup ||
      !publicGeographyLevels([displayGroup]).length ||
      !label ||
      label === 'England')
  )
    return null;
  const type = council
    ? `${council}-tier local authority`
    : label === 'England'
      ? 'country'
      : label === 'NHS region'
        ? label
        : label?.toLowerCase().replace('middle-layer', 'middle layer');
  if (!type) return null;
  const acronym =
    label === 'Integrated care board'
      ? ' (ICB)'
      : label === 'Middle-layer super output area'
        ? ' (MSOA)'
        : '';
  return {
    name,
    code,
    // MSOA names repeat across England, so only the code tells two apart.
    type: acronym === ' (MSOA)' ? `${type} ${code}` : type,
    caption: type.charAt(0).toUpperCase() + type.slice(1) + acronym,
    council,
  };
}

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

// Search lists an indicator if the area has ever had a figure, but its newest period can be blank.
// The row then shows the last real figure, whose England match is older than the table data holds.
async function withLatestFigures(api: ApiClient, entry: SelectedIndicator, code: string) {
  const local = entry.areaData.find(({ areaCode }) => areaCode === code);
  const figures = local?.observations.filter(({ value }) => value !== null) ?? [];
  if (!local || !figures.length || figures.length === local.observations.length) return entry;
  const others = entry.areaData.filter(({ areaCode }) => areaCode !== code);
  const england =
    code === ENGLAND_AREA_CODE
      ? others
      : await loadAreaData(api, String(entry.detail.shortId), [ENGLAND_AREA_CODE]);
  return { ...entry, areaData: [...england, { ...local, observations: figures }] };
}

async function loadData(
  args: LoaderFunctionArgs,
  area: AreaLookup,
  council: ReturnType<typeof publicCouncilTier>,
  url: URL,
  pageSize: number,
) {
  const api = args.context.get(apiContext);
  const params = url.searchParams;
  const sort = params.get('sort') === 'name-desc' ? 'name-desc' : 'name-asc';
  const query = queryText(params.get('q'), MAX_INDICATOR_QUERY_LENGTH);
  const filters = new URLSearchParams({
    areaCode: area.code,
    sort,
    page: String(searchPageNumber(params.get('page'))),
    limit: String(pageSize),
  });
  if (query) filters.set('q', query);
  const {
    indicators,
    total,
    limit,
    page = 1,
  } = await api.get(`/api/indicators/search?${filters}`, indicatorSearchResultSchema);
  const selection = new URL(url);
  selection.search = '';
  selection.searchParams.set('as', area.code);
  for (const { shortId } of indicators) selection.searchParams.append('is', String(shortId));
  const data = await loadIndicatorTableData(
    { ...args, params: {}, request: new Request(selection) },
    area.displayGroup ? [area.displayGroup] : [],
    false,
    'recentPerSeries',
  );
  const selected = await loadInBatches(data.selected, (entry) =>
    withLatestFigures(api, entry, area.code),
  );
  const entries = await withTopicRanges(api, { ...data, selected }, council);
  const table = topicDataTableModel(entries, null, data.benchmarkGeography);
  return { total, limit, page, sort, query, table };
}

export async function loadGeographyPage(args: LoaderFunctionArgs) {
  const code = args.params.code?.toUpperCase();
  if (!code || !/^E\d{8}$/.test(code)) throw new Response('Not Found', { status: 404 });
  const shared = sharedLoaderArgs(args);
  const api = shared.context.get(apiContext);
  const url = new URL(args.request.url);
  const [found] = await api.get(`/api/areas/lookup?areaCode=${code}`, areaLookupListSchema);
  const area = found && describeArea(found, url.searchParams.get('tier'));
  if (!found || !area) throw new Response('Not Found', { status: 404 });
  if (area.code !== args.params.code)
    throw redirect(geographyHref(area.code) + pageSearch(url), 301);
  const overview = loadPopulation(api, area.code);
  const content = loadData(
    shared,
    found,
    area.council,
    url,
    args.context.get(searchPageSizeContext),
  );
  const completed = url.pathname.endsWith('.data')
    ? undefined
    : await Promise.allSettled([overview, content]);
  return {
    area,
    overview: completed?.[0].status === 'fulfilled' ? completed[0].value : overview,
    content: completed?.[1].status === 'fulfilled' ? completed[1].value : content,
  };
}

export type GeographyPageData = Awaited<ReturnType<typeof loadGeographyPage>>;
