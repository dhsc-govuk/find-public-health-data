/** Where a version of an indicator stands: a draft, scheduled for publication, or published. */
export const INDICATOR_VERSION_STATUSES = ['draft', 'scheduled', 'published'] as const;

export type IndicatorVersionStatus = (typeof INDICATOR_VERSION_STATUSES)[number];
