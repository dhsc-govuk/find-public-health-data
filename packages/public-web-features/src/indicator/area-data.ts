import { type IndicatorAreaData, pickAreaCodes } from '@fphd/public-api-features/contract';
import {
  v0AreaListSchema,
  v0DataSchema,
  v0DimensionListSchema,
  v0IndicatorSchema,
} from '@fphd/public-api-features/v0/contract';
import { type ApiClient, apiPath } from '@fphd/web-server/api-client';

import { dimensionSlugsOf, v0AreaData } from './v0-data.ts';

/** Codes for a v0 list parameter, which takes them separated by commas. */
function codeList(codes: readonly string[]): string {
  return codes.map(encodeURIComponent).join(',');
}

/**
 * One indicator's data for the given areas, asking only for the codes the API accepts. Every
 * area the API knows is in the answer, in the order given, including one with no data.
 */
export async function loadAreaData(
  api: ApiClient,
  shortId: number,
  codes: string[],
): Promise<IndicatorAreaData[]> {
  const accepted = pickAreaCodes(codes, Number.POSITIVE_INFINITY);
  if (accepted.length === 0) return [];
  const rows = await api.get(
    `/v0/data?indicator=${shortId}&area=${codeList(accepted)}`,
    v0DataSchema,
  );
  const names = new Map(rows.map(({ area }) => [area.code, area.name]));
  const unnamed = accepted.filter((code) => !names.has(code));
  const slugs = dimensionSlugsOf(rows);
  const [dimensions, areas, valueNotes] = await Promise.all([
    slugs.length === 0
      ? []
      : api.get(`/v0/dimensions?slug=${slugs.join(',')}`, v0DimensionListSchema),
    unnamed.length === 0 ? [] : api.get(`/v0/areas?area=${codeList(unnamed)}`, v0AreaListSchema),
    // The notes' text is in the indicator's metadata, which is only worth reading for a note.
    rows.some(({ note }) => note !== null)
      ? api
          .get(apiPath`/v0/indicators/${String(shortId)}`, v0IndicatorSchema)
          .then(({ valueNotes }) => valueNotes)
      : [],
  ]);
  for (const { code, name } of areas) names.set(code, name);

  return v0AreaData(rows, {
    areas: accepted.flatMap((code) => {
      const name = names.get(code);
      return name === undefined ? [] : [{ code, name }];
    }),
    dimensions,
    noteTexts: new Map(valueNotes.map(({ code, text }) => [code, text])),
  });
}
