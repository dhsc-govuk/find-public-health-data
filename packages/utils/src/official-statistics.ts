/** The official statistics designations an indicator may have, in the order its page offers them. */
export const OFFICIAL_STATISTICS_DESIGNATIONS = [
  'official-statistics',
  'accredited-official-statistics',
  'official-statistics-in-development',
] as const;

export type OfficialStatisticsDesignation = (typeof OFFICIAL_STATISTICS_DESIGNATIONS)[number];

export const OFFICIAL_STATISTICS_DESIGNATION_LABELS: Readonly<
  Record<OfficialStatisticsDesignation, string>
> = {
  'official-statistics': 'Official statistics',
  'accredited-official-statistics': 'Accredited official statistics',
  'official-statistics-in-development': 'Official statistics in development',
};
