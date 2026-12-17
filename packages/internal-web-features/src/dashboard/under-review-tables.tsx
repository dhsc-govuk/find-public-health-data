import type { IndicatorSort } from '@fphd/internal-api-features/contract';
import {
  INDICATOR_HEADINGS,
  INDICATOR_KEYS,
  INDICATOR_SORT_COLUMNS,
  indicatorCells,
} from './indicator-cells.tsx';
import type { IndicatorAdminListItem } from './loader.ts';
import { SortableTable } from './sortable-table.tsx';

const ASSIGNED_HEADINGS = { ...INDICATOR_HEADINGS, reviewers: 'Assigned reviewers' };

const ASSIGNED_SORT_COLUMNS = { ...INDICATOR_SORT_COLUMNS, reviewers: 'reviewer' } as const;

const ASSIGNED_KEYS: (keyof typeof ASSIGNED_HEADINGS)[] = [
  'name',
  'reviewers',
  ...INDICATOR_KEYS.slice(1),
];

function assignedCells(indicator: IndicatorAdminListItem) {
  return {
    ...indicatorCells(indicator),
    reviewers: (
      <ul className="govuk-list govuk-!-margin-bottom-0">
        {indicator.draftReviewers.map((reviewer) => (
          <li key={reviewer.id}>{reviewer.name}</li>
        ))}
      </ul>
    ),
  };
}

/** A queue's indicators, the sort it is in and how to sort it another way. */
export interface QueueTableProps {
  indicators: IndicatorAdminListItem[];
  sort: IndicatorSort | undefined;
  sortHref: (sort: IndicatorSort) => string;
}

function IndicatorQueueTable({
  name,
  ownOrder,
  indicators,
  sort,
  sortHref,
}: QueueTableProps & { name: string; ownOrder: string }) {
  return (
    <SortableTable
      name={name}
      ownOrder={ownOrder}
      headings={INDICATOR_HEADINGS}
      keys={INDICATOR_KEYS}
      sortColumns={INDICATOR_SORT_COLUMNS}
      rows={indicators.map((indicator) => ({ id: indicator.id, cells: indicatorCells(indicator) }))}
      sort={sort}
      sortHref={sortHref}
    />
  );
}

function AssignedQueueTable({
  name,
  indicators,
  sort,
  sortHref,
}: QueueTableProps & { name: string }) {
  return (
    <SortableTable
      name={name}
      ownOrder="oldest submission first"
      headings={ASSIGNED_HEADINGS}
      keys={ASSIGNED_KEYS}
      sortColumns={ASSIGNED_SORT_COLUMNS}
      rows={indicators.map((indicator) => ({ id: indicator.id, cells: assignedCells(indicator) }))}
      sort={sort}
      sortHref={sortHref}
    />
  );
}

/** The submissions waiting for reviewers, oldest first. */
export function UnassignedTable(props: QueueTableProps) {
  return props.indicators.length === 0 ? (
    <p className="govuk-body">No unassigned indicators</p>
  ) : (
    <IndicatorQueueTable
      {...props}
      name="Unassigned indicators"
      ownOrder="oldest submission first"
    />
  );
}

/** The submissions in review, with their reviewers, oldest first. */
export function AssignedTable(props: QueueTableProps) {
  return props.indicators.length === 0 ? (
    <p className="govuk-body">No assigned indicators</p>
  ) : (
    <AssignedQueueTable {...props} name="Assigned indicators" />
  );
}

/** The submissions in review assigned to the reviewer, oldest first. */
export function ReviewTable(props: QueueTableProps) {
  return props.indicators.length === 0 ? (
    <p className="govuk-body">No assigned indicators under review</p>
  ) : (
    <AssignedQueueTable {...props} name="Indicators to review" />
  );
}

/** The approved indicators waiting to be published, soonest publication date first. */
export function ScheduledTable(props: QueueTableProps) {
  return props.indicators.length === 0 ? (
    <p className="govuk-body">There are no scheduled indicators.</p>
  ) : (
    <IndicatorQueueTable
      {...props}
      name="Scheduled indicators"
      ownOrder="soonest publication date first"
    />
  );
}

/** The submitted updates waiting for the core team's decision, oldest first. */
export function AwaitingDecisionTable(props: QueueTableProps) {
  return props.indicators.length === 0 ? (
    <p className="govuk-body">There are no updates waiting for a decision.</p>
  ) : (
    <IndicatorQueueTable
      {...props}
      name="Updates waiting for a decision"
      ownOrder="oldest submission first"
    />
  );
}
