import {
  areaDisplayGroupListSchema,
  frameworkDetailSchema,
  indicatorPeriodFiltersSchema,
  indicatorRangeSchema,
  indicatorSearchResultSchema,
  topicDetailSchema,
  topicSummaryListSchema,
  topicTrendSummarySchema,
} from '@fphd/public-api-features/contract';
import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import { type ApiClient, type ApiResponseSchema, apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { pageSearch } from '@fphd/web-server/page-url';
import { type LoaderFunctionArgs, RouterContextProvider, redirect } from 'react-router';
import {
  type BrowseScope,
  defaultSort,
  scopeApiPath,
  scopeParam,
  scopePath,
} from '../browse-scope.ts';
import { areasInGeographyGroup } from '../geography/groups.ts';
import { loadInBatches } from '../indicator/batches.ts';
import { loadIndicatorTableData } from '../indicator/loader.ts';
import { loadSearch, lookUpChosenAreas } from '../search/loader.ts';
import { DIMENSIONS } from '../search/url.ts';
import { compactTopicAreaTable, compactTopicDataTable } from './compact-table.ts';
import {
  DEFAULT_TOPIC_AREA_GROUP,
  TOPIC_AREA_FALLBACK_GROUPS,
  TOPIC_AREA_GROUPS,
  topicTableSelection,
} from './data.ts';
import { narrowsTopicIndicators, topicDataKey, topicSort } from './filters.ts';
import { topicOverviewModel } from './overview-model.ts';
import { topicPageContent } from './page-content.ts';
import { topicAreaTableModel, topicDataTableModel } from './table-models.ts';

export type { TopicDetail, TopicSummary } from '@fphd/public-api-features/contract';

/** How many of a topic's indicators its overview shows when the topic highlights none. */
const BACKFILLED_HIGHLIGHTS = 4;

/**
 * Kept free of the GOV.UK components in @fphd/ui so it can be unit-tested without the jsdom/SSR
 * environment they need. Its React-free `@fphd/ui/markdown` entry is the exception.
 *
 * The listed topics' helper is imported when the loader runs, as the search page's loader imports
 * it, because a module both imported and loaded on demand stays in the bundle that imports it.
 */
export async function loadTopics({ context }: LoaderFunctionArgs) {
  const [topics, { listedTopics }] = await Promise.all([
    context.get(apiContext).get('/api/topics', topicSummaryListSchema),
    import('./listed-topics.ts'),
  ]);
  return listedTopics(topics);
}

async function loadScopedDetail(api: ApiClient, slug: string, scope: BrowseScope) {
  const path = `${scopeApiPath(scope)}${apiPath`/${slug}`}`;
  return scope === 'topic'
    ? api.get(path, topicDetailSchema)
    : api.get(path, frameworkDetailSchema);
}

export function sharedLoaderArgs(args: LoaderFunctionArgs) {
  const api = args.context.get(apiContext);
  const reads = new Map<object, Map<string, Promise<unknown>>>();
  const sharedApi: ApiClient = {
    ...api,
    get<T>(path: string, schema: ApiResponseSchema<T>): Promise<T> {
      let paths = reads.get(schema);
      if (!paths) {
        paths = new Map();
        reads.set(schema, paths);
      }
      const existing = paths.get(path);
      if (existing) return existing as Promise<T>;
      const pending = api.get(path, schema);
      paths.set(path, pending);
      return pending;
    },
  };
  const context = new RouterContextProvider();
  context.set(apiContext, sharedApi);
  return { ...args, context };
}

export async function loadTopicPage(args: LoaderFunctionArgs, scope: BrowseScope = 'topic') {
  const sharedArgs = sharedLoaderArgs(args);
  const sharedApi = sharedArgs.context.get(apiContext);
  const { slug } = args.params;
  if (!slug) throw new Error('loadTopicPage expects a slug param');
  const topic = await loadScopedDetail(sharedApi, slug, scope);
  const url = new URL(args.request.url);
  // A case variant has one permanent home, so it 301s. A slug the topic carried before a rename
  // 302s, because the topic could be renamed back to it.
  if (topic.slug !== slug) {
    const status = slug.toLowerCase() === topic.slug ? 301 : 302;
    throw redirect(`${scopePath(scope)}/${topic.slug}${pageSearch(url)}`, status);
  }
  indicatorPeriodFiltersSchema.parse(Object.fromEntries(url.searchParams));
  // Filter forms redirect before any streaming response has started.
  if (DIMENSIONS.some(({ param }) => url.searchParams.has(`${param}-add`))) {
    await loadTopic(
      sharedArgs,
      url.searchParams.get('tab-topic') === 'areas' ? 'areas' : 'data',
      scope,
    );
  }
  const overview = loadTopic(sharedArgs, 'overview', scope).then(({ overview }) =>
    overview
      ? {
          search: overview.search,
          trends: overview.trends,
          area: overview.area,
          unavailableArea: overview.unavailableArea,
          highlights: topicOverviewModel(
            overview.selected,
            overview.search.gaCodes[0],
            overview.search.gaAreaNames[overview.search.gaCodes[0] ?? ''] ?? 'England',
          ),
        }
      : null,
  );
  const content = loadTopic(sharedArgs, 'data', scope).then(({ content }) =>
    content
      ? {
          ...content,
          search: topicTableSearch(content.search),
          listing: { sort: content.listing.sort },
          data: {
            selectedAreas: content.data.selectedAreas,
            areasLimited: content.data.areasLimited,
          },
          table: compactTopicDataTable(
            topicDataTableModel(
              content.data.selected,
              topic.slug,
              content.data.benchmarkGeography,
              content.listing.sort,
              scope,
            ),
          ),
        }
      : null,
  );
  const areas = loadTopic(sharedArgs, 'areas', scope).then(({ content }) =>
    content
      ? {
          ...content,
          search: topicTableSearch(content.search),
          listing: { sort: content.listing.sort },
          data: {
            selectedAreas: content.data.selectedAreas,
            areasLimited: content.data.areasLimited,
          },
          table: compactTopicAreaTable(
            topicAreaTableModel(
              content.data.selected,
              content.data.benchmarkGeography,
              topic.slug,
              scope,
            ),
          ),
        }
      : null,
  );
  // Settle document data before React Router starts its deferred-data timeout.
  const completed = url.pathname.endsWith('.data')
    ? undefined
    : await Promise.allSettled([overview, content, areas]);
  return {
    topic,
    pageContent: topicPageContent(topic),
    overview: completed?.[0].status === 'fulfilled' ? completed[0].value : overview,
    content: completed?.[1].status === 'fulfilled' ? completed[1].value : content,
    areas: completed?.[2].status === 'fulfilled' ? completed[2].value : areas,
  };
}

/** The areas of a type that Area summaries lists. Its local authorities are the upper tier. */
function areaSummaryAreas<T extends { code: string }>(areas: T[], group: string) {
  return areasInGeographyGroup(
    areas,
    group === 'Local authorities' ? 'Upper-tier local authorities' : group,
  );
}

/**
 * The geography type Area summaries opens on when the link names none. It is the type of the area
 * the Overview shows, which is the first area chosen. Area summaries keeps the default type when no
 * area is chosen or when it doesn't list the area, such as a lower-tier local authority.
 */
async function chosenAreaGroup(api: ApiClient, params: URLSearchParams) {
  const [area] = await lookUpChosenAreas(api, params);
  return area &&
    TOPIC_AREA_GROUPS.includes(area.displayGroup) &&
    areaSummaryAreas([area], area.displayGroup).length > 0
    ? area.displayGroup
    : DEFAULT_TOPIC_AREA_GROUP;
}

/** How many of the topic's indicators have data for a geography type, with no other filter. */
async function topicAreaGroupTotal(
  api: ApiClient,
  filterSlug: string,
  group: string,
  scope: BrowseScope,
) {
  const { total } = await api.get(
    `/api/indicators/search?${scopeParam(scope)}=${encodeURIComponent(filterSlug)}&displayGroup=${encodeURIComponent(group)}&page=1&limit=1`,
    indicatorSearchResultSchema,
  );
  return total;
}

/**
 * The geography type Area summaries opens on when the link names none and `search`, for the
 * default type, found no indicators: the first type the topic has data for, or the default when
 * it has none.
 */
async function topicAreaGroupWithData(
  api: ApiClient,
  filterSlug: string,
  search: Awaited<ReturnType<typeof loadSearch>>,
  scope: BrowseScope,
) {
  // A topic with indicators is always among its own facet topics.
  if (
    scope === 'topic'
      ? search.facets.topics.length === 0
      : !search.facets.classifications.some(
          ({ dimension, slug: value }) => dimension === 'framework' && value === filterSlug,
        )
  )
    return DEFAULT_TOPIC_AREA_GROUP;
  // A search with no filters has already counted the default type.
  if (
    narrowsTopicIndicators(search) &&
    (await topicAreaGroupTotal(api, filterSlug, DEFAULT_TOPIC_AREA_GROUP, scope)) > 0
  )
    return DEFAULT_TOPIC_AREA_GROUP;
  const totals = await Promise.all(
    TOPIC_AREA_FALLBACK_GROUPS.map(async (group) => ({
      group,
      total: await topicAreaGroupTotal(api, filterSlug, group, scope),
    })),
  );
  return totals.find(({ total }) => total > 0)?.group ?? DEFAULT_TOPIC_AREA_GROUP;
}

function topicTableSearch(search: Awaited<ReturnType<typeof loadSearch>>) {
  return {
    ...search,
    // Table rows already carry the displayed indicator fields; filters only need the totals.
    searchResult: { ...search.searchResult, indicators: [] },
    facets: { ...search.facets, topics: [] },
  };
}

/**
 * The client turns the API's 404 into a thrown 404 Response, so React Router renders the
 * nearest not-found boundary instead of the page component. It also encodes the slug —
 * React Router decodes %2F inside a single dynamic segment, so an un-encoded slug of
 * '../internal' would normalise the request onto a different API route entirely.
 */
export async function loadTopic(
  args: LoaderFunctionArgs,
  tab = new URL(args.request.url).searchParams.get('tab-topic'),
  scope: BrowseScope = 'topic',
) {
  const { context, params, request } = args;
  const { slug } = params;

  if (!slug) {
    // `topics/:slug` cannot match without a segment, so reaching here means the route table
    // and this loader have drifted apart — a wiring bug, not a request the user can make.
    throw new Error('loadTopic expects a slug param; check the route that renders it');
  }

  const topic = await loadScopedDetail(context.get(apiContext), slug, scope);
  const filterSlug = 'classificationSlug' in topic ? topic.classificationSlug : topic.slug;
  const url = new URL(request.url);
  // The topic's own slug, not the address's, which may be a case variant or an earlier slug.
  const path = `${scopePath(scope)}/${encodeURIComponent(topic.slug)}`;
  if (tab === null || tab === 'overview') {
    const loadedSearch = await loadSearch(args, {
      pinnedScope: { type: scope, filterSlug },
      path,
    });
    const search = {
      ...loadedSearch,
      gaCodes: loadedSearch.gaCodes.slice(0, 1),
      geoLevels: [] as string[],
    };
    const chosen = search.gaCodes[0];
    const trendsPath = `${scopeApiPath(scope)}${apiPath`/${topic.slug}/trends`}`;
    const trendsFor = (areaCode?: string) =>
      context
        .get(apiContext)
        .get(
          areaCode ? `${trendsPath}?areaCode=${encodeURIComponent(areaCode)}` : trendsPath,
          topicTrendSummarySchema,
        );
    // A chosen area with no data for any of the topic's indicators has no figures to show.
    const areaTrends = async () => {
      const trends = await trendsFor(chosen);
      return { trends, unavailable: chosen !== undefined && trends.total === 0 };
    };
    // Every indicator the topic highlights, or with none highlighted, the first four it lists.
    const highlighted = async () => {
      const chosenIds = 'highlightedShortIds' in topic ? topic.highlightedShortIds : undefined;
      const highlightIds = chosenIds?.length
        ? chosenIds
        : search.searchResult.indicators
            .slice(0, BACKFILLED_HIGHLIGHTS)
            .map(({ shortId }) => shortId);
      const dataUrl = new URL(request.url);
      dataUrl.search = '';
      for (const id of highlightIds) dataUrl.searchParams.append('is', String(id));
      for (const code of search.gaCodes) dataUrl.searchParams.append('as', code);
      for (const level of search.geoLevels) dataUrl.searchParams.append('als', level);
      const data = highlightIds.length
        ? await loadIndicatorTableData(
            { ...args, params: {}, request: new Request(dataUrl) },
            search.displayGroups,
            false,
            'lastEightPeriodsPerSeries',
          )
        : null;
      return { search, selected: data ? topicTableSelection(data.selected, 5, 8) : [] };
    };
    const [overview, { trends, unavailable }] = await Promise.all([highlighted(), areaTrends()]);
    const name = chosen ? (search.gaAreaNames[chosen] ?? chosen) : undefined;
    return {
      topic,
      content: null,
      overview: {
        ...overview,
        trends,
        area: chosen && name && !unavailable ? { code: chosen, name } : undefined,
        unavailableArea: unavailable ? name : undefined,
      },
    };
  }
  if (tab !== 'data' && tab !== 'areas') return { topic, content: null, overview: null };
  const requestedGroup = url.searchParams.get('geo') ?? '';
  const areaGroups =
    tab === 'areas'
      ? context
          .get(apiContext)
          .get(
            `/api/areas?${TOPIC_AREA_GROUPS.map((group) => `displayGroup=${encodeURIComponent(group)}`).join('&')}`,
            areaDisplayGroupListSchema,
          )
      : Promise.resolve([]);
  const summaryGroup = TOPIC_AREA_GROUPS.includes(requestedGroup)
    ? requestedGroup
    : tab === 'areas' && !requestedGroup
      ? await chosenAreaGroup(context.get(apiContext), url.searchParams)
      : DEFAULT_TOPIC_AREA_GROUP;
  const searchFor = (geographyGroup?: string) =>
    loadSearch(args, {
      pinnedScope: { type: scope, filterSlug },
      path,
      complete: true,
      ...(geographyGroup ? { geographyGroup, geographyPreviews: areaGroups } : {}),
    });
  const [loadedSearch, groups] = await Promise.all([
    searchFor(tab === 'areas' ? summaryGroup : undefined),
    areaGroups,
  ]);
  // Area summaries opens on the default type only if the topic has indicators for it. A chosen area
  // of the type keeps it open, because another type's search would drop the area.
  const openingGroup =
    tab === 'areas' &&
    summaryGroup !== requestedGroup &&
    loadedSearch.gaCodes.length === 0 &&
    loadedSearch.searchResult.total === 0
      ? await topicAreaGroupWithData(context.get(apiContext), filterSlug, loadedSearch, scope)
      : summaryGroup;
  const search = openingGroup === summaryGroup ? loadedSearch : await searchFor(openingGroup);
  const listing = {
    sort: topicSort(url.searchParams.get('sort'), scope) ?? defaultSort(scope),
    indicators: search.searchResult.indicators,
  };
  const dataUrl = new URL(request.url);
  dataUrl.search = '';
  for (const { shortId } of listing.indicators) dataUrl.searchParams.append('is', String(shortId));
  for (const code of search.gaCodes) dataUrl.searchParams.append('as', code);
  if (tab !== 'areas' || search.gaCodes.length === 0) {
    for (const level of search.geoLevels) dataUrl.searchParams.append('als', level);
  }
  const defaultAreas =
    tab === 'areas' &&
    url.searchParams.getAll('ga').length === 0 &&
    url.searchParams.getAll('geo').length === 0;
  const data = await loadIndicatorTableData(
    {
      ...args,
      params: {},
      request: new Request(dataUrl),
    },
    search.displayGroups,
    tab === 'areas',
  );
  if (tab === 'data') {
    data.selected = await withTopicRanges(context.get(apiContext), data);
  }
  return {
    topic,
    overview: null,
    content: {
      dataKey: topicDataKey({ pathname: path, search: url.search }, scope),
      search:
        tab === 'areas'
          ? {
              ...search,
              geographyOptions: {
                ...search.geographyOptions,
                previews: groups.map(({ displayGroup, areas }) => ({
                  name: displayGroup,
                  areas: areaSummaryAreas(areas, displayGroup),
                })),
              },
            }
          : search,
      listing,
      data: { ...data, selected: topicTableSelection(data.selected, tab === 'areas' ? 0 : 5) },
      defaultAreas,
    },
  };
}

export async function withTopicRanges(
  api: ApiClient,
  data: Pick<
    Awaited<ReturnType<typeof loadIndicatorTableData>>,
    'selected' | 'selectedAreas' | 'benchmarkGeography'
  >,
  councilTier?: 'upper' | 'lower',
) {
  const levels = [
    ...new Set(
      data.selectedAreas
        .filter(({ code }) => code !== ENGLAND_AREA_CODE)
        .map(({ code }) => data.benchmarkGeography.levelByCode[code])
        .filter((level): level is string => Boolean(level)),
    ),
  ];
  const ids = [...new Set(data.selected.map(({ detail }) => detail.shortId))];
  const ranges = await loadInBatches(
    ids.flatMap((id) => levels.map((level) => ({ id, level }))),
    async ({ id, level }) => {
      try {
        const { periods } = await api.get(
          `${apiPath`/api/indicators/${String(id)}/range`}?${councilTier ? `tier=${councilTier}` : `displayGroup=${encodeURIComponent(level)}`}`,
          indicatorRangeSchema,
        );
        return { id, level, periods };
      } catch (error) {
        if (error instanceof Response && error.status === 404) return { id, level, periods: [] };
        throw error;
      }
    },
  );
  return data.selected.map((entry) => ({
    ...entry,
    ranges: {
      ...entry.ranges,
      ...Object.fromEntries(
        ranges
          .filter(({ id }) => id === entry.detail.shortId)
          .map(({ level, periods }) => [level, periods]),
      ),
    },
  }));
}
