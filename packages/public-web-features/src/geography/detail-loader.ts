import { type AreaLookup, areaLookupListSchema } from '@fphd/public-api-features/contract';
import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import { apiContext } from '@fphd/web-server/api-context';
import { pageSearch } from '@fphd/web-server/page-url';
import { searchPageSizeContext } from '@fphd/web-server/search-page-size-context';
import { type LoaderFunctionArgs, redirect } from 'react-router';
import { DIMENSIONS } from '../search/url.ts';
import { sharedLoaderArgs } from '../topic/loader.ts';
import { loadData } from './data-loader.ts';
import { areaTypeLabel, publicCouncilTier, publicGeographyLevels } from './groups.ts';
import { geographyHref } from './links.ts';
import { loadOverview } from './overview-loader.ts';

export function describeArea({ code, name, displayGroup }: AreaLookup, tier: string | null) {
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
  const content = loadData(
    shared,
    found,
    area.council,
    url,
    args.context.get(searchPageSizeContext),
  );
  // A no-script filter redirect must reach the router before streaming starts.
  if (DIMENSIONS.some(({ param }) => url.searchParams.has(`${param}-add`))) await content;
  const overview = loadOverview(api, area.code, area.council);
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
