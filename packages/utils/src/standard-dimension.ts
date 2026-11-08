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

export const STANDARD_DIMENSION_LABELS: Readonly<Record<StandardDimension, string>> = {
  sex: 'Sex',
  age: 'Age',
  deprivation: 'Deprivation',
  ethnicity: 'Ethnicity',
  'socioeconomic-group': 'Socioeconomic group',
  religion: 'Religion',
  sexuality: 'Sexuality',
};

/** The standard dimensions whose rows name a scheme in a column of their own. */
export const SCHEMELESS_DIMENSIONS: readonly StandardDimension[] = ['sex', 'age'];
