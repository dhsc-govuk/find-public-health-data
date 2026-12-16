import { v0IndicatorSchema } from '@fphd/public-api-features/v0/contract';
import { apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import type { LoaderFunctionArgs } from 'react-router';

import { findGeographyGroups } from '../geography/loader.ts';
import { isIndicatorSegment } from './paths.ts';
import { loadIndicatorAreas } from './v0-areas.ts';

export async function loadGeography({ context, request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const api = context.get(apiContext);

  const level = url.searchParams.get('level') ?? '';
  const displayGroup = url.searchParams.get('displayGroup') ?? level;
  const indicator = url.searchParams.get('indicator') ?? undefined;
  if (indicator && !isIndicatorSegment(indicator))
    return new Response('Not Found', { status: 404 });
  // The page asks by short id. A slug, from an older link, costs one more read.
  const shortId =
    indicator === undefined
      ? undefined
      : /^\d+$/.test(indicator)
        ? Number(indicator)
        : (await api.get(apiPath`/v0/indicators/${indicator}`, v0IndicatorSchema)).shortId;
  const groups = await findGeographyGroups(api, {
    level: displayGroup,
    query: url.searchParams.get('q') ?? '',
    indicatorAreas:
      shortId === undefined ? undefined : (filters) => loadIndicatorAreas(api, shortId, filters),
    publicOnly: url.searchParams.get('scheme') === 'public',
  });
  return Response.json(displayGroup ? { areas: groups.flatMap(({ areas }) => areas) } : { groups });
}
