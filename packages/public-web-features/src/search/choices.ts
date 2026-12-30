import { useMemo } from 'react';
import { useLocation, useNavigation } from 'react-router';
import { LIST_PARAMS, PERIOD_PARAMS, type SearchState } from './url.ts';

/**
 * The loaded search with the choices the address being loaded changes. The rest stay as loaded,
 * because the loader drops the values a page doesn't offer.
 */
export function pendingChoices<T extends SearchState>(
  loaded: T,
  current: URLSearchParams,
  pending: URLSearchParams,
): T {
  const values = (params: URLSearchParams, key: string) => [
    ...new Set(params.getAll(key).filter(Boolean)),
  ];
  const changed = (...keys: string[]) =>
    keys.some((key) => values(current, key).join('\n') !== values(pending, key).join('\n'));
  const next: SearchState = { ...loaded };
  if (changed('q')) next.q = pending.get('q')?.trim() ?? '';
  if (changed('subtopic')) next.subtopics = values(pending, 'subtopic');
  for (const key of PERIOD_PARAMS) if (changed(key)) next[key] = pending.get(key) ?? '';
  for (const { param, stateKey } of LIST_PARAMS) {
    // An area belongs to a geography type, so a new one never goes with the type loaded before it.
    const keys = param === 'ga' || param === 'geo' ? ['ga', 'geo'] : [param];
    if (changed(...keys)) Object.assign(next, { [stateKey]: values(pending, param) });
  }
  return next as T;
}

/** What a page's addresses also hold, or how to read it from the address a choice builds on. */
export type PageParams =
  | Record<string, string>
  | ((params: URLSearchParams) => Record<string, string>);

/**
 * The address a new choice builds on, and the search it holds. While a choice loads they are ahead
 * of the search the page shows, so the next choice keeps it.
 */
export function useChoices<T extends SearchState>(loaded: T, pageParams: PageParams = {}) {
  const location = useLocation();
  const navigation = useNavigation();
  const search =
    navigation.location?.pathname === location.pathname
      ? navigation.location.search
      : location.search;
  // The filter pane forgets the choices it is sending when these become another object.
  const choices = useMemo(
    () =>
      search === location.search
        ? loaded
        : pendingChoices(loaded, new URLSearchParams(location.search), new URLSearchParams(search)),
    [loaded, location.search, search],
  );
  const params = new URLSearchParams(search);
  const extraParams = typeof pageParams === 'function' ? pageParams(params) : pageParams;
  return { choices, params, extraParams };
}
