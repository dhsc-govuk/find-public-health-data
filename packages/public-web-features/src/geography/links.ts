import { indicatorPath } from '@fphd/utils/indicator-path';
import type { GeographyPageData } from './detail-loader.ts';
import { areasInGeographyGroup } from './groups.ts';

export const FIND_GEOGRAPHY_PATH = '/geography';

/** One council can sit in both tiers under one code, so the lower tier is named in the link. */
export function geographyHref(code: string, group?: string): string {
  const path = `${FIND_GEOGRAPHY_PATH}/${encodeURIComponent(code)}`;
  const inBothTiers =
    areasInGeographyGroup([{ code }], 'Upper-tier local authorities').length > 0 &&
    areasInGeographyGroup([{ code }], 'Lower-tier local authorities').length > 0;
  return group === 'Lower-tier local authorities' && inBothTiers ? `${path}?tier=lower` : path;
}

export type IndicatorArea = Pick<GeographyPageData['area'], 'code' | 'name' | 'council'>;
export function geographyIndicatorHref(slug: string, { code, council }: IndicatorArea) {
  const params = new URLSearchParams({ as: code });
  if (council === 'lower') params.set(`tier-${code}`, 'lower');
  return `${indicatorPath(slug)}?${params}`;
}
