import type {
  BaselineManifest,
  DataMigrationRelationships,
} from '@fphd/db-operations/data-migration-contract';

/**
 * An indicator the seed keeps, with the first calendar year of its observations it keeps. An
 * indicator without one keeps every year, including those before its published start date.
 */
export interface SeedIndicator {
  shortId: number;
  fromYear?: number;
}

/** The seed's indicators. The seed README says what each one covers. */
export const SEED_INDICATORS: readonly SeedIndicator[] = [
  { shortId: 108, fromYear: 2015 },
  { shortId: 241 },
  { shortId: 30309 },
  { shortId: 40501, fromYear: 2015 },
  { shortId: 92026, fromYear: 2015 },
  { shortId: 92031 },
  { shortId: 92033, fromYear: 2015 },
  { shortId: 92443, fromYear: 2015 },
  { shortId: 92708, fromYear: 2021 },
  { shortId: 93279 },
  { shortId: 93622, fromYear: 2015 },
  { shortId: 93861 },
  { shortId: 93995 },
  { shortId: 94194, fromYear: 2015 },
];

const ENGLAND_CODE = 'E92000001';

/** The display groups whose current areas the seed keeps, beside England. */
const SEED_DISPLAY_GROUPS: readonly string[] = [
  'Statistical regions',
  'Local authorities',
  'GP practices',
  'Integrated care boards',
  'NHS regions',
];

/** Whether the seed keeps an area's observations: England, or a current area of a kept group. */
export function isSeedArea(
  area: { code: string; isCurrent: boolean },
  displayGroup: string | null,
): boolean {
  if (area.code === ENGLAND_CODE) return true;
  return area.isCurrent && displayGroup !== null && SEED_DISPLAY_GROUPS.includes(displayGroup);
}

/** Whether the seed keeps an observation of the indicator that starts on `fromDate`. */
export function isSeedPeriod(indicator: SeedIndicator, fromDate: string): boolean {
  return indicator.fromYear === undefined || Number(fromDate.slice(0, 4)) >= indicator.fromYear;
}

/** The relationships of the seed's indicators, in the order the package gives them. */
export function seedRelationships(
  relationships: DataMigrationRelationships,
  shortIds: readonly number[],
): DataMigrationRelationships {
  const kept = new Set(shortIds);
  const keep = ({ fingertipsId }: { fingertipsId: number }) => kept.has(fingertipsId);
  return {
    ...relationships,
    indicators: relationships.indicators.filter((id) => kept.has(id)),
    areaContextIndicators: relationships.areaContextIndicators.filter((id) => kept.has(id)),
    indicatorTopics: relationships.indicatorTopics.filter(keep),
    indicatorSubtopics: relationships.indicatorSubtopics.filter(keep),
    indicatorDataUpdatedAt: Object.fromEntries(
      Object.entries(relationships.indicatorDataUpdatedAt).filter(([id]) => kept.has(Number(id))),
    ),
    indicatorClassifications: relationships.indicatorClassifications.filter(keep),
  };
}

/** The package's source provenance, with the lists that name indicators cut to the seed's. */
export function seedSource(
  source: BaselineManifest['source'],
  shortIds: readonly number[],
): BaselineManifest['source'] {
  const kept = new Set(shortIds);
  const keep = ({ indicator_id }: { indicator_id: number }) => kept.has(indicator_id);
  return {
    ...source,
    ...(source.observation_corrections && {
      observation_corrections: source.observation_corrections.filter(keep),
    }),
    ...(source.profile_metadata && { profile_metadata: source.profile_metadata.filter(keep) }),
    ...(source.analytical_reconciliations && {
      analytical_reconciliations: source.analytical_reconciliations.filter(keep),
    }),
  };
}
