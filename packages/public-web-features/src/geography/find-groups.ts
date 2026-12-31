import {
  DEFAULT_AREA_SEARCH_RESULTS,
  MAX_AREA_NAME_LENGTH,
  queryText,
} from '@fphd/public-api-features/contract';
import { publicGeographyGroups } from './groups.ts';
import type { GeographyOptions } from './loader.ts';

export const england = { code: 'E92000001', name: 'England' };
export const groupLabels: Record<string, string> = {
  'Integrated care boards (ICBs)': 'Integrated care board (ICB)',
  'Upper-tier local authorities': 'Upper-tier local authority',
  'Lower-tier local authorities': 'Lower-tier local authority',
  'Middle layer super output areas (MSOAs)': 'Middle layer super output area (MSOA)',
  'NHS regions': 'NHS region',
  'Statistical regions': 'Statistical region',
};
export const displayLimit = 100;

export function nameQuery(params: URLSearchParams) {
  return (params.get('q') ?? '').trim().slice(0, MAX_AREA_NAME_LENGTH);
}

// Only the rendered catalogue includes the code suffix on duplicate names.
export function mayMatchSuffix(query: string) {
  return /[()]|^e?\d+$/i.test(query);
}

// The resource caps the raw search across all levels, including non-public ones.
// At the cap we need the catalogue to know which levels match and their totals.
export function needsCatalogue(groups: GeographyOptions['groups']) {
  return (
    groups.reduce((count, group) => count + group.areas.length, 0) >= DEFAULT_AREA_SEARCH_RESULTS
  );
}

export function linkGroups(groups: GeographyOptions['groups'], query: string) {
  const term = queryText(query, MAX_AREA_NAME_LENGTH).toLowerCase();
  return publicGeographyGroups(groups)
    .map(({ name, areas }) => {
      const counts = new Map<string, number>();
      for (const area of areas) counts.set(area.name, (counts.get(area.name) ?? 0) + 1);
      const matches = areas
        .map((area) =>
          (counts.get(area.name) ?? 0) > 1
            ? { code: area.code, name: `${area.name} (${area.code})` }
            : area,
        )
        .filter((area) => area.name.toLowerCase().includes(term));
      return { name, areas: matches.slice(0, displayLimit), total: matches.length };
    })
    .filter((group) => !query || group.total > 0);
}
