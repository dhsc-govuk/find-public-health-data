import type { DataTableReferenceList } from '@fphd/internal-api-features/contract';
import type { IndicatorStatus } from '@fphd/utils/indicator-status';

const PUBLISHER_GUIDANCE_PATH = '/publish/guidance';

/**
 * The id of every heading and field row on the guidance page, which the contents list and the
 * section pages' guidance links point at. The page's test checks that each one is on the page.
 */
export const GUIDANCE_ANCHORS = [
  'data-table-format',
  'data-table-file-format',
  'data-table-columns',
  'data-table-values',
  'data-table-periods',
  'data-table-names',
  'data-table-example',
  'reference-data',
  'data-table-problems',
  'data-table-limits',
  'data-table-contact',
  'accessible-content',
  'sentence-length',
  'technical-terms',
  'plain-language',
  'vocabulary',
  'markdown',
  'equations',
  'data-attributes',
  'data-attributes-value-types',
  'data-attributes-ages',
  'data-attributes-time-periods',
  'data-attributes-polarity',
  'metadata',
  'mandatory-fields',
  'sex-gender-and-ethnicity',
  'name',
  'definition',
  'rationale',
  'numerator',
  'denominator',
  'standardised-fields',
  'standard-calculation-methods',
  'standard-ci-methods',
  'dependent-fields',
  'non-standard-calculation-method',
  'disclosure-control',
  'other-organisations',
  'other-or-modified-ci-method',
  'policy-goal',
  'caveats',
  'interpretation-notes',
  'tagging',
  'research-and-statistics-link',
  'publishing',
  'update-frequency',
  'publishing-date',
  'notes-for-reviewers',
  'team-qa-check',
  'variation',
  'quality-assurance',
  'data-quality-issues',
  'ci-method-justification',
  'data-sources-justification',
  'inequalities',
  'exclusions',
  'automation-tools',
  'sponsors-and-stakeholders',
  'reviewer-comments',
  'review-process',
  'updating-indicators',
] as const;

export type GuidanceAnchor = (typeof GUIDANCE_ANCHORS)[number];

export function publisherGuidancePath(anchor: GuidanceAnchor): string {
  return `${PUBLISHER_GUIDANCE_PATH}#${anchor}`;
}

/** Where a publisher downloads one list of the reference data a data table must match. */
export function referenceDataPath(list: DataTableReferenceList): string {
  return `${PUBLISHER_GUIDANCE_PATH}/reference-data/${list}`;
}

/** The last part of each workflow diagram page's path, by the indicators the diagram follows. */
export const WORKFLOW_DIAGRAM_SLUGS = {
  new: 'new-indicator',
  live: 'update',
} as const satisfies Readonly<Record<IndicatorStatus, string>>;

/** The page that shows a workflow diagram at the full width of the window. */
export function workflowDiagramPath(indicatorStatus: IndicatorStatus): string {
  return `${PUBLISHER_GUIDANCE_PATH}/workflow-diagram/${WORKFLOW_DIAGRAM_SLUGS[indicatorStatus]}`;
}
