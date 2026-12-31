/**
 * What an upload to a live indicator does to its published data. `replace` replaces all of it. The
 * others change part of it, and an upload may do any mix of them.
 */
export const DATA_UPDATE_KINDS = ['add', 'revise', 'correct', 'replace'] as const;

export type DataUpdateKind = (typeof DATA_UPDATE_KINDS)[number];

/** Why an update replaced a published row: the figure was updated, or it was wrong. */
export const OBSERVATION_CHANGE_TYPES = ['revised', 'corrected'] as const;

export type ObservationChangeType = (typeof OBSERVATION_CHANGE_TYPES)[number];
