import type { AreaLookup } from '@fphd/public-api-features/contract';
import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import type { ApiClient } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import type { LoaderFunctionArgs } from 'react-router';
import { loadAreaData } from '../indicator/area-data.ts';
import { loadInBatches } from '../indicator/batches.ts';
import type { SelectedIndicator } from '../indicator/loader.ts';
import { loadIndicatorTableEntries } from '../indicator/table-loader.ts';
import { type IndicatorFacets, loadSearch, redirectToResultPage } from '../search/loader.ts';
import { searchPageNumber } from '../search/pagination.ts';
import type { SearchState } from '../search/url.ts';
import { topicDataKey, topicSort } from '../topic/filters.ts';
import { withTopicRanges } from '../topic/loader.ts';
import { topicDataTableModel } from '../topic/table-models.ts';
import type { publicCouncilTier } from './groups.ts';
import { geographyHref } from './links.ts';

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
  return { ...entry, areaData: [{ ...local, observations: figures }, ...england] };
}

export async function loadAreaSearch(
  args: LoaderFunctionArgs,
  code: string,
  url: URL,
  pageSize?: number,
) {
  const result = await loadSearch(args, {
    path: geographyHref(code),
    fixedAreaCode: code,
    ...(pageSize
      ? { page: { number: searchPageNumber(url.searchParams.get('page')), size: pageSize } }
      : { complete: true }),
  });
  if (pageSize) redirectToResultPage(url, result.searchResult.page);
  return result;
}

export async function loadData(
  args: LoaderFunctionArgs,
  area: AreaLookup,
  council: ReturnType<typeof publicCouncilTier>,
  url: URL,
  results = loadAreaSearch(args, area.code, url),
  /** The spread of values across the area's type, which costs a request for every indicator. */
  withRanges = true,
) {
  const api = args.context.get(apiContext);
  const params = url.searchParams;
  const path = geographyHref(area.code);
  const sort = topicSort(params.get('sort'), 'geography') ?? 'name-asc';
  const { searchResult, ...filters } = await results;
  const { indicators, total, limit, page = 1 } = searchResult;
  const search: SearchState & { facets: IndicatorFacets } = filters;
  const codes = area.code === ENGLAND_AREA_CODE ? [area.code] : [area.code, ENGLAND_AREA_CODE];
  const data = await loadIndicatorTableEntries(
    api,
    indicators.map(({ shortId }) => shortId),
    codes,
  );
  const selected = await loadInBatches(data, (entry) => withLatestFigures(api, entry, area.code));
  const level = area.displayGroup ?? area.areaType;
  const benchmarkGeography = { regionByCode: {}, levelByCode: { [area.code]: level } };
  const entries = withRanges
    ? await withTopicRanges(
        api,
        {
          benchmarkGeography,
          selectedAreas: [{ code: area.code, name: area.name, level }],
          selected,
        },
        council,
      )
    : selected;
  // The API has sorted across every page; sorting again here would reorder just this one.
  const table = topicDataTableModel(entries, null, benchmarkGeography);
  return {
    total,
    limit,
    page,
    sort,
    search,
    table,
    dataKey: topicDataKey({ pathname: path, search: url.search }, 'geography'),
  };
}
