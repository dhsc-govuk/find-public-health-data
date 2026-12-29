import {
  areaDisplayGroupListSchema,
  postcodeAreasSchema,
} from '@fphd/public-api-features/contract';
import type { ApiClient } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import type { LoaderFunctionArgs } from 'react-router';
import {
  england,
  groupLabels,
  linkGroups,
  mayMatchSuffix,
  nameQuery,
  needsCatalogue,
} from './find-groups.ts';
import { publicGeographyGroups, sourceGeographyGroup } from './groups.ts';
import { findGeographyGroups } from './loader.ts';

async function browse(api: ApiClient, query: string, full: boolean) {
  if (query && !mayMatchSuffix(query) && !full) {
    const groups = await findGeographyGroups(api, { query });
    if (!needsCatalogue(groups)) return linkGroups(groups, query);
  }
  const params = new URLSearchParams();
  for (const source of new Set(Object.keys(groupLabels).map(sourceGeographyGroup))) {
    params.append('displayGroup', source);
  }
  const catalogue = await api.get(`/api/areas?${params}`, areaDisplayGroupListSchema);
  return linkGroups(
    catalogue.map(({ displayGroup, areas }) => ({ name: displayGroup, areas })),
    query,
  );
}

const malformed = 'Enter a full UK postcode, like TR11 3PX';

async function lookup(api: ApiClient, value: string | null) {
  if (value === null) return null;
  const raw = value.trim().toUpperCase();
  if (!raw) return { error: 'Enter a postcode', postcode: value };
  if (!/^[A-Z]{1,2}[0-9][A-Z0-9]?\s*[0-9][A-Z]{2}$/.test(raw))
    return { error: malformed, postcode: value };
  const key = raw.replace(/\s+/g, '');
  try {
    const { postcode, areas } = await api.get(
      `/api/areas/postcode?postcode=${key}`,
      postcodeAreasSchema,
    );
    const groups = publicGeographyGroups(
      areas.map((area) => ({ name: area.displayGroup ?? '', areas: [area] })),
    );
    const rows = groups.flatMap(({ name, areas }) =>
      areas.map(({ code, name: areaName }) => ({
        group: name,
        label: groupLabels[name],
        code,
        name: areaName,
      })),
    );
    return { postcode, rows: [...rows, { group: 'England', label: 'Country', ...england }] };
  } catch (error) {
    if (error instanceof Response && error.status === 404)
      return { postcode: `${key.slice(0, -3)} ${key.slice(-3)}` };
    throw error;
  }
}

export async function loadFindGeography({ context, request }: LoaderFunctionArgs) {
  const api = context.get(apiContext);
  const params = new URL(request.url).searchParams;
  const query = nameQuery(params);
  const [groups, result] = await Promise.all([
    browse(api, query, params.has('live')),
    lookup(api, params.get('postcode')),
  ]);
  return { query, groups, result };
}

export type FindGeographyData = Awaited<ReturnType<typeof loadFindGeography>>;
