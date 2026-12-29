import { titleFromPage } from '@fphd/ui';
import { type ClientLoaderFunctionArgs, useFetcher, useLoaderData } from 'react-router';
import { linkGroups, mayMatchSuffix, nameQuery, needsCatalogue } from './find-groups.ts';
import { type FindGeographyData, loadFindGeography } from './find-loader.ts';
import { FindGeographyPage } from './find-page.tsx';
import type { GeographyOptions } from './loader.ts';
import { sectionFailure } from './section-failure.ts';

export const loader = loadFindGeography;
export const meta = titleFromPage;

export async function clientLoader({ request, serverLoader }: ClientLoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const query = nameQuery(params);
  if (!params.has('live') || params.has('postcode')) return serverLoader<typeof loader>();
  try {
    if (query && !mayMatchSuffix(query)) {
      const response = await fetch(`/geographies?q=${encodeURIComponent(query)}`, {
        signal: request.signal,
      });
      if (!response.ok) throw response;
      const { groups }: Pick<GeographyOptions, 'groups'> = await response.json();
      if (!needsCatalogue(groups))
        return { query, groups: linkGroups(groups, query), result: null };
    }
    return await serverLoader<typeof loader>();
  } catch (error) {
    sectionFailure(error, request.signal);
    return { query, groups: null, result: null };
  }
}

export default function FindGeographyRoute() {
  const data = useLoaderData<typeof loader>();
  const { load, reset, data: matches } = useFetcher<FindGeographyData>();
  return <FindGeographyPage {...data} matches={matches} load={load} cancel={reset} />;
}
