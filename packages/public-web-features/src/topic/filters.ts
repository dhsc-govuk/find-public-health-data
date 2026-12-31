import { INDICATOR_SORTS, type IndicatorSort } from '@fphd/utils/indicator-sort';
import { defaultSort, type ListingScope, scopeAllowsSort } from '../browse-scope.ts';
import { DIMENSIONS, PERIOD_PARAMS, type SearchState } from '../search/url.ts';

// The topic Data tab doesn't offer the search page's "Recently updated" order.
export type TopicSort = Exclude<IndicatorSort, 'recently-updated'>;

export const TOPIC_SORT_VALUES = INDICATOR_SORTS.filter(
  (sort): sort is TopicSort => sort !== 'recently-updated',
);

export function topicSort(value: unknown, scope: ListingScope = 'topic'): TopicSort | undefined {
  return TOPIC_SORT_VALUES.find((sort) => sort === value && scopeAllowsSort(scope, sort));
}

const AREA_SORT_PARAMS = ['areaRowSort', 'sortAreas'];

export function topicDisplayParams(params: URLSearchParams): Record<string, string> {
  // Without JavaScript the columns form submits one param for each column.
  const columns = params.getAll('columns-topic').join(',');
  return {
    ...Object.fromEntries(
      [...params].filter(([key]) => key === 'sort' || AREA_SORT_PARAMS.includes(key)),
    ),
    ...(columns ? { 'columns-topic': columns } : {}),
  };
}

/**
 * The topic query with these areas and geography types chosen on a tab. The page of results goes,
 * as the new choice changes what the results are.
 */
export function topicGeographyParams(
  params: URLSearchParams,
  tab: 'overview' | 'data' | 'areas',
  gaCodes: readonly string[],
  geoLevels: readonly string[],
): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete('ga');
  next.delete('geo');
  next.delete('page');
  next.set('tab-topic', tab);
  for (const code of gaCodes) next.append('ga', code);
  for (const level of geoLevels) next.append('geo', level);
  return next;
}

export function fixedGeographyParams(params: URLSearchParams) {
  for (const key of ['ga', 'geo', 'geo-level', 'geo-q', 'areaCode', 'subtopic', '_routes'])
    params.delete(key);
  params.set('tab-geography', 'data');
}

export function topicDataKey(
  url: { pathname: string; search: string },
  scope: ListingScope = 'topic',
) {
  const params = new URLSearchParams(url.search);
  if (scope === 'geography') fixedGeographyParams(params);
  params.delete('columns-topic');
  params.delete(scope === 'geography' ? 'tab-geography' : 'tab-topic');
  // React Router adds _routes to a data request that loads only some routes. The loader sees it in
  // the request URL, but the browser's URL never has it, so the two keys would never match.
  params.delete('_routes');
  for (const key of AREA_SORT_PARAMS) params.delete(key);
  params.set('sort', topicSort(params.get('sort'), scope) ?? defaultSort(scope));
  params.sort();
  return `${url.pathname}?${params}`;
}

/**
 * Whether a search term, an indicator filter or a chosen area narrows the topic's indicators. A
 * geography type alone doesn't: it only says which areas to show.
 */
export function narrowsTopicIndicators(state: SearchState) {
  return (
    state.q !== '' ||
    Boolean(state.subtopics?.length) ||
    state.gaCodes.length > 0 ||
    DIMENSIONS.some(({ stateKey }) => (state[stateKey] as string[]).length > 0) ||
    PERIOD_PARAMS.some((key) => Boolean(state[key]))
  );
}
