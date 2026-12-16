import {
  DEFAULT_INDICATOR_SEARCH_RESULTS,
  type IndicatorSummary,
} from '@fphd/public-api-features/contract';
import { v0IndicatorListSchema } from '@fphd/public-api-features/v0/contract';
import type { ApiClient } from '@fphd/web-server/api-client';

/** The indicators that match search text, best first, as many as the page lists. */
export async function findIndicators(
  api: ApiClient,
  query: string,
  limit = DEFAULT_INDICATOR_SEARCH_RESULTS,
): Promise<IndicatorSummary[]> {
  const found = await api.get(
    `/v0/indicators?q=${encodeURIComponent(query)}`,
    v0IndicatorListSchema,
  );
  return found.slice(0, limit).map(({ shortId, slug, name }) => ({ shortId, slug, name }));
}
