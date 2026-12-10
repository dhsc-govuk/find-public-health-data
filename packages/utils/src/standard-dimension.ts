/**
 * The dimensions the public API gives their own columns. Every other dimension is custom, in the
 * numbered `category` columns.
 */
export const STANDARD_DIMENSIONS = [
  'sex',
  'age',
  'deprivation',
  'ethnicity',
  'socioeconomic-group',
  'religion',
  'sexuality',
] as const;

export type StandardDimension = (typeof STANDARD_DIMENSIONS)[number];
