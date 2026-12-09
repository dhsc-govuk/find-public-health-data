import type { UpdateChange } from './contract.ts';

/** Stored changes whose tasks and fields the update journey still asks. */
export const KNOWN_UPDATE_CHANGES: UpdateChange[] = [
  {
    task: 'polarity',
    parts: [{ kind: 'value', field: 'polarity', value: 'Higher is better' }],
  },
  {
    task: 'update-summary',
    parts: [{ kind: 'value', field: 'updateSummary', value: 'Changed the polarity.' }],
  },
];

/**
 * Stored changes as updates submitted them before the update journey removed their tasks or
 * renamed their fields, with one change that is not a change at all. The tasks are Copyright and
 * data re-use, Numerator, Denominator and Data quality. Value type and units asked for a unit, and
 * Period type for a period type, by fields since replaced.
 */
export const STALE_UPDATE_CHANGES: unknown[] = [
  {
    task: 'copyright-and-data-reuse',
    parts: [{ kind: 'value', field: 'hasCustomCopyright', value: 'Yes' }],
  },
  {
    task: 'numerator',
    parts: [{ kind: 'text', field: 'definition', before: 'Deaths', after: 'All deaths' }],
  },
  {
    task: 'denominator',
    parts: [{ kind: 'value', field: 'disclosureControl', value: 'Rounding' }],
  },
  {
    task: 'data-quality',
    parts: [{ kind: 'value', field: 'hasDataQualityIssues', value: 'No' }],
  },
  {
    task: 'value-type-and-units',
    parts: [{ kind: 'value', field: 'unitId', value: 'Per 100,000 population' }],
  },
  {
    task: 'period-type',
    parts: [{ kind: 'value', field: 'periodType', value: 'Calendar year' }],
  },
  { task: 'polarity', parts: 'Higher is better' },
];
