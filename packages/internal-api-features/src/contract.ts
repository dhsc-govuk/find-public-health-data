/**
 * The wire contract for the internal API, shared by its routers and the internal web app's
 * loaders. Like the public contract it imports only zod and the slug rule, on its own subpath,
 * so the web app takes no Express or database dependency. Ids appear here and nowhere in the
 * public contract: a write needs a stable address, and the slug changes with the name.
 */
export * from './data-table/data-table-check-contract.ts';
export {
  DATA_TABLE_COLUMNS,
  type DataTableColumn,
  REQUIRED_COLUMNS,
} from './data-table/data-table-columns.ts';
export * from './data-table/data-table-filter-contract.ts';
export { nameKey } from './data-table/data-table-names.ts';
export * from './data-table/data-table-reference-contract.ts';
export { ALL_AGES_NAME, ALL_SEXES_NAME } from './data-table/data-table-rows.ts';
export * from './data-table/data-upload-contract.ts';
export * from './edit-version-contract.ts';
export * from './field-errors-contract.ts';
export * from './indicator-contract.ts';
export * from './indicator-history-contract.ts';
export * from './indicator-schedule-contract.ts';
export * from './indicator-sort-contract.ts';
export * from './indicator-workflow-contract.ts';
export * from './notes-for-reviewers-contract.ts';
export * from './publishing-status-contract.ts';
export * from './review-response-contract.ts';
export * from './reviewer-notes-contract.ts';
export * from './revision-response-contract.ts';
export * from './sections/indicator-ages-contract.ts';
export * from './sections/indicator-benchmarking-contract.ts';
export * from './sections/indicator-calculation-contract.ts';
export * from './sections/indicator-confidence-intervals-contract.ts';
export * from './sections/indicator-definition-and-rationale-contract.ts';
export * from './sections/indicator-format-and-sources-contract.ts';
export * from './sections/indicator-justifications-contract.ts';
export * from './sections/indicator-other-comments-contract.ts';
export * from './sections/indicator-other-notes-and-caveats-contract.ts';
export * from './sections/indicator-period-type-contract.ts';
export * from './sections/indicator-polarity-contract.ts';
export * from './sections/indicator-publishing-date-contract.ts';
export * from './sections/indicator-qa-confirmation-contract.ts';
export * from './sections/indicator-research-links-contract.ts';
export * from './sections/indicator-section-contract.ts';
export * from './sections/indicator-sex-gender-and-ethnicity-contract.ts';
export * from './sections/indicator-tagging-contract.ts';
export * from './sections/indicator-update-frequency-contract.ts';
export * from './sections/indicator-update-summary-contract.ts';
export * from './sections/indicator-value-type-and-units-contract.ts';
export * from './sections/indicator-variance-and-quality-contract.ts';
export * from './sign-ins-contract.ts';
export * from './topic-content-contract.ts';
export * from './topic-contract.ts';
export * from './update-decision-contract.ts';
