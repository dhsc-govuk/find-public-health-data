import {
  type AreaLookup,
  areaLookupListSchema,
  displayGroupListSchema,
  type IndicatorFacets,
  indicatorFacetsSchema,
  indicatorPeriodFiltersSchema,
  indicatorSearchResultSchema,
  MAX_FILTER_LABEL_LENGTH,
  MAX_FILTER_VALUE_LENGTH,
  MAX_FILTER_VALUES,
  MAX_INDICATOR_FILTER_RESULTS,
  MAX_INDICATOR_QUERY_LENGTH,
  pickAreaCodes,
  queryText,
  topicSummaryListSchema,
} from '@fphd/public-api-features/contract';
import { searchSort } from '@fphd/utils/indicator-sort';
import type { ApiClient } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { pagePath } from '@fphd/web-server/page-url';
import { searchPageSizeContext } from '@fphd/web-server/search-page-size-context';
import type { LoaderFunctionArgs } from 'react-router';
import { redirect } from 'react-router';
import { defaultSort, type PinnedScope, scopeParam } from '../browse-scope.ts';
import {
  normalizePublicLevels,
  publicGeographyLevels,
  sourceGeographyGroup,
} from '../geography/groups.ts';
import { loadGeographyOptions } from '../geography/loader.ts';
import { MAX_SELECTED_AREAS } from '../selection-limits.ts';
import { fixedGeographyParams, topicSort } from '../topic/filters.ts';
import { searchPageNumber } from './pagination.ts';
import { DIMENSIONS, type DimensionConfig, PERIOD_PARAMS } from './url.ts';

/**
 * The topics the search page's Topics tab lists. The search route's loader is built by a factory
 * the route's component also reaches, so this module is in the browser's bundle too. The listed
 * topics' Markdown helper is imported only when the loader runs, on the server, which keeps the
 * Markdown renderer out of that bundle.
 */
async function loadListedTopics(api: ApiClient) {
  const [topics, { listedTopics }] = await Promise.all([
    api.get('/api/topics', topicSummaryListSchema),
    import('../topic/listed-topics.ts'),
  ]);
  return listedTopics(topics);
}

export function redirectToResultPage(url: URL, returnedPage = 1) {
  const params = url.searchParams;
  const page = String(returnedPage);
  if (params.has('page') && params.get('page') !== page) {
    params.set('page', page);
    throw redirect(pagePath(url), { status: 302 });
  }
}

/**
 * The search page reads one page of results at a time. A page number that isn't one of the
 * result pages redirects to the nearest that is: the first for anything but a whole number, and
 * the last for one past the end.
 */
export async function loadSearchPage(args: LoaderFunctionArgs, publicGeographies: boolean) {
  const url = new URL(args.request.url);
  const params = url.searchParams;
  const [search, topicResults] = await Promise.all([
    loadSearch(args, {
      publicGeographies,
      page: {
        number: searchPageNumber(params.get('page')),
        size: args.context.get(searchPageSizeContext),
      },
    }),
    loadListedTopics(args.context.get(apiContext)),
  ]);
  redirectToResultPage(url, search.searchResult.page);
  return {
    ...search,
    sort: searchSort(params.get('sort')),
    geographyLookupUrl: publicGeographies ? '/geographies?scheme=public' : '/geographies',
    topicResults,
  };
}

export type {
  IndicatorFacets,
  IndicatorSearchResult,
  IndicatorSearchRow,
} from '@fphd/public-api-features/contract';

function pickStrings(params: URLSearchParams, key: string): string[] {
  const maxLength = key === 'source' ? MAX_FILTER_LABEL_LENGTH : MAX_FILTER_VALUE_LENGTH;
  return [...new Set(params.getAll(key).filter((v) => v !== '' && v.length <= maxLength))].slice(
    0,
    MAX_FILTER_VALUES,
  );
}

function buildSearchQuery(
  query: string,
  params: URLSearchParams,
  displayGroups: string[],
  areaCodes: string[],
): string {
  const parts: string[] = [];

  if (query) {
    parts.push(`q=${encodeURIComponent(query)}`);
  }
  for (const subtopic of pickStrings(params, 'subtopic')) {
    parts.push(`subtopic=${encodeURIComponent(subtopic)}`);
  }

  for (const dim of DIMENSIONS) {
    for (const val of pickStrings(params, dim.param)) {
      parts.push(`${dim.apiParam ?? dim.param}=${encodeURIComponent(val)}`);
    }
  }

  const validatedGeo = pickStrings(params, 'geo').filter((g) => displayGroups.includes(g));
  for (const g of new Set(validatedGeo.map(sourceGeographyGroup))) {
    parts.push(`displayGroup=${encodeURIComponent(g)}`);
  }
  for (const code of areaCodes) {
    parts.push(`areaCode=${encodeURIComponent(code)}`);
  }
  for (const key of PERIOD_PARAMS) {
    const value = params.get(key);
    if (value) parts.push(`${key}=${encodeURIComponent(value.slice(0, MAX_FILTER_VALUE_LENGTH))}`);
  }

  return parts.join('&');
}

/** The values the facets offer for a filter, as the URL writes them. */
function offeredValues(facets: IndicatorFacets, dim: DimensionConfig): string[] {
  if (dim.isTopicDimension) return facets.topics.map(({ slug }) => slug);
  if (dim.stateKey === 'sources') return facets.sources;
  if (dim.stateKey === 'valueTypes') return facets.valueTypes;
  if (dim.stateKey === 'yearTypes') return facets.yearTypes;
  return facets.classifications
    .filter(({ dimension }) => dimension === dim.classificationDimension)
    .map(({ slug }) => slug);
}

/** The query without the filter values the facets don't offer, which no checkbox could untick. */
function withOfferedValues(
  params: URLSearchParams,
  facets: IndicatorFacets,
  dimensions: DimensionConfig[],
): URLSearchParams {
  const offered = new Map(
    dimensions.map((dim) => [dim.param, new Set(offeredValues(facets, dim))] as const),
  );
  return new URLSearchParams(
    [...params].filter(([name, value]) => offered.get(name)?.has(value) ?? true),
  );
}

/**
 * The areas a link chooses that the API places in a display group, in the order they were picked,
 * which is their order in the URL. A topic page's sections share one read per path, so they all
 * look the areas up here.
 */
export async function lookUpChosenAreas(api: ApiClient, params: URLSearchParams) {
  const codes = pickAreaCodes(params.getAll('ga'), MAX_SELECTED_AREAS);
  if (codes.length === 0) return [];
  const areas = await api.get(
    `/api/areas/lookup?${codes.map((code) => `areaCode=${encodeURIComponent(code)}`).join('&')}`,
    areaLookupListSchema,
  );
  return areas
    .filter((a): a is AreaLookup & { displayGroup: string } => Boolean(a.displayGroup))
    .toSorted((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code));
}

export async function loadSearch(
  { context, request }: LoaderFunctionArgs,
  {
    pinnedScope,
    fixedAreaCode,
    path = '/search',
    geographyGroup,
    geographyPreviews,
    complete = false,
    publicGeographies = false,
    page,
  }: {
    pinnedScope?: PinnedScope;
    fixedAreaCode?: string;
    path?: string;
    geographyGroup?: string;
    geographyPreviews?: Promise<
      { displayGroup: string; areas: { code: string; name: string }[] }[]
    >;
    complete?: boolean;
    publicGeographies?: boolean;
    /** The page of results to read, and how many results a page holds. Without one, the API's default. */
    page?: { number: number; size: number };
  } = {},
) {
  const url = new URL(request.url);
  const params = new URLSearchParams(url.searchParams);
  if (fixedAreaCode) fixedGeographyParams(params);
  const period = indicatorPeriodFiltersSchema.parse(Object.fromEntries(params));
  for (const key of PERIOD_PARAMS) {
    params.delete(key);
    if (period[key]) params.set(key, period[key]);
  }
  const pinnedParam = pinnedScope ? scopeParam(pinnedScope.type) : undefined;
  if (pinnedScope && pinnedParam) {
    params.delete(pinnedParam);
    params.delete(`${pinnedParam}-add`);
    params.set(pinnedParam, pinnedScope.filterSlug);
    // A framework page has no topic or subtopic filter, so neither may narrow it unseen.
    if (pinnedScope.type === 'framework')
      for (const key of ['t', 't-add', 'subtopic']) params.delete(key);
  }
  const api = context.get(apiContext);
  const query = queryText(params.get('q'), MAX_INDICATOR_QUERY_LENGTH);

  const addParams = DIMENSIONS.map((d) => d.param);
  const hasAddControl = addParams.some((p) => params.has(`${p}-add`));

  // A topic or geography page offers only the filter values its own indicators carry.
  const facetsPath = pinnedScope
    ? `/api/indicators/facets?${pinnedParam}=${encodeURIComponent(pinnedScope.filterSlug)}`
    : fixedAreaCode
      ? `/api/indicators/facets?areaCode=${encodeURIComponent(fixedAreaCode)}`
      : '/api/indicators/facets';

  const [catalogueGroups, chosenAreas] = await Promise.all([
    fixedAreaCode ? [] : api.get('/api/areas/display-groups', displayGroupListSchema),
    lookUpChosenAreas(api, params),
  ]);
  const publicOnly = publicGeographies || Boolean(pinnedScope && !geographyGroup);
  const displayGroups = publicOnly ? publicGeographyLevels(catalogueGroups) : catalogueGroups;
  if (publicOnly) {
    const levels = normalizePublicLevels(params.getAll('geo'));
    params.delete('geo');
    for (const level of levels) params.append('geo', level);
  }
  if (geographyGroup) {
    params.delete('geo');
    if (displayGroups.includes(geographyGroup)) params.set('geo', geographyGroup);
  }

  const resolved = chosenAreas.filter((a) => !geographyGroup || a.displayGroup === geographyGroup);
  const gaCodes = resolved.map((a) => a.code);
  const gaAreaNames: Record<string, string> = Object.fromEntries(
    resolved.map((a) => [a.code, a.name]),
  );

  if (hasAddControl) {
    const facets = await api.get(facetsPath, indicatorFacetsSchema);

    const next = new URLSearchParams(params);
    next.delete('page');
    // The path already names the page's own topic or framework.
    if (pinnedParam) next.delete(pinnedParam);

    for (const dim of DIMENSIONS) {
      const addKey = `${dim.param}-add`;
      const typed = next.get(addKey)?.trim() ?? '';
      next.delete(addKey);
      if (!typed) continue;

      let match: string | undefined;
      if (dim.isTopicDimension) {
        match = facets.topics.find((t) => t.title.toLowerCase() === typed.toLowerCase())?.slug;
      } else if (dim.valueIsLabel) {
        const list =
          dim.stateKey === 'sources'
            ? facets.sources
            : dim.stateKey === 'valueTypes'
              ? facets.valueTypes
              : facets.yearTypes;
        match = list.find((s) => s.toLowerCase() === typed.toLowerCase());
      } else if (dim.classificationDimension) {
        match = facets.classifications.find(
          (c) =>
            c.dimension === dim.classificationDimension &&
            c.name.toLowerCase() === typed.toLowerCase(),
        )?.slug;
      }

      if (match && !next.getAll(dim.param).includes(match)) {
        next.append(dim.param, match);
      }
    }

    const search = next.toString();
    throw redirect(`${path}${search ? `?${search}` : ''}`, { status: 302 });
  }

  const scope = fixedAreaCode ? 'geography' : pinnedScope?.type;
  const sort = scope
    ? (topicSort(params.get('sort'), scope) ?? defaultSort(scope))
    : searchSort(params.get('sort'));
  const searchQueryFor = (filters: URLSearchParams) =>
    [
      buildSearchQuery(query, filters, displayGroups, fixedAreaCode ? [fixedAreaCode] : gaCodes),
      sort === 'relevance' ? '' : `sort=${sort}`,
      fixedAreaCode && /^(trend|period)-/.test(sort) ? `sortArea=${fixedAreaCode}` : '',
      page === undefined ? '' : `page=${page.number}&limit=${page.size}`,
    ]
      .filter(Boolean)
      .join('&');
  const runSearch = (searchQuery: string) =>
    api.get(
      `/api/indicators/search${searchQuery ? `?${searchQuery}` : ''}`,
      indicatorSearchResultSchema,
    );
  const requestedQuery = searchQueryFor(params);

  const [facets, requestedResult, geographyOptions] = await Promise.all([
    api.get(facetsPath, indicatorFacetsSchema),
    runSearch(requestedQuery),
    geographyPreviews
      ? geographyPreviews.then((previews) =>
          loadGeographyOptions(api, params, displayGroups, { publicOnly, previews }),
        )
      : loadGeographyOptions(api, params, displayGroups, { publicOnly }),
  ]);

  // The facets arrive with the results, so a query with a value they don't offer is run again.
  // A topic page's own topic always applies.
  const filters = withOfferedValues(
    params,
    facets,
    pinnedParam ? DIMENSIONS.filter(({ param }) => param !== pinnedParam) : DIMENSIONS,
  );
  const searchQuery = searchQueryFor(filters);
  const firstResult =
    searchQuery === requestedQuery ? requestedResult : await runSearch(searchQuery);

  let searchResult = firstResult;
  if (complete && firstResult.indicators.length < firstResult.total) {
    const indicators = [...firstResult.indicators];
    for (let page = 2; indicators.length < firstResult.total; page++) {
      const next = new URLSearchParams(searchQuery);
      next.set('page', String(page));
      next.set('limit', String(MAX_INDICATOR_FILTER_RESULTS));
      const result = await api.get(`/api/indicators/search?${next}`, indicatorSearchResultSchema);
      if (!result.indicators.length || result.page !== page)
        throw new Response('Bad Gateway', { status: 502 });
      indicators.push(...result.indicators);
    }
    searchResult = { ...firstResult, indicators };
  }

  const validatedGeo = pickStrings(params, 'geo').filter((g) => displayGroups.includes(g));
  const subtopics = pickStrings(params, 'subtopic');

  return {
    q: query,
    topics: pinnedParam === 't' ? [] : pickStrings(filters, 't'),
    ...(subtopics.length ? { subtopics } : {}),
    indicatorTypes: pickStrings(filters, 'it'),
    lifeStages: pickStrings(filters, 'ls'),
    frameworks: pinnedParam === 'fw' ? [] : pickStrings(filters, 'fw'),
    populations: pickStrings(filters, 'pg'),
    inequalities: pickStrings(filters, 'eq'),
    sources: pickStrings(filters, 'source'),
    valueTypes: pickStrings(filters, 'vt'),
    yearTypes: pickStrings(filters, 'per'),
    geoLevels: validatedGeo,
    gaCodes,
    gaAreaNames,
    ...period,
    displayGroups,
    facets,
    searchResult,
    geographyOptions,
    areasLimited:
      pickAreaCodes(params.getAll('ga'), Number.POSITIVE_INFINITY).length > MAX_SELECTED_AREAS,
  };
}
