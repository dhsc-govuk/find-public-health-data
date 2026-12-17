import type { IndicatorSortColumn } from '@fphd/internal-api-features/contract';
import { A, formatDate } from '@fphd/ui';
import { indicatorOverviewPath } from '../indicator-overview/paths.ts';
import { StatusTag } from '../status-tag/status-tag.tsx';
import type { IndicatorAdminListItem } from './loader.ts';
import { publishingDate } from './publishing-date.ts';

/** The dashboard's columns, which every table of indicators on it shows. */
export const INDICATOR_HEADINGS = {
  name: 'Indicator name',
  teamName: 'Team',
  createdBy: 'Created by',
  updatedAt: 'Last edited',
  lastEditedBy: 'Last edited by',
  publishingDate: 'Publishing date',
  indicatorStatus: 'Indicator status',
  publishingStatus: 'Publishing status',
};

export type IndicatorCellKey = keyof typeof INDICATOR_HEADINGS;

export const INDICATOR_KEYS: IndicatorCellKey[] = [
  'name',
  'teamName',
  'createdBy',
  'updatedAt',
  'lastEditedBy',
  'publishingDate',
  'indicatorStatus',
  'publishingStatus',
];

/** The sort each column's heading asks the API for; a column left out cannot be sorted. */
export const INDICATOR_SORT_COLUMNS: Partial<Record<IndicatorCellKey, IndicatorSortColumn>> = {
  name: 'name',
  teamName: 'team',
  createdBy: 'creator',
  updatedAt: 'edited',
  lastEditedBy: 'editor',
  publishingDate: 'pubdate',
  indicatorStatus: 'status',
};

function PublishingDateCell({ indicator }: { indicator: IndicatorAdminListItem }) {
  const shown = publishingDate(indicator);
  if (shown === null) return <>Not entered yet</>;
  return (
    <>
      <time dateTime={shown.date}>{formatDate(shown.date, 'long')}</time>
      {shown.note === null ? null : ` (${shown.note})`}
    </>
  );
}

export function indicatorCells(indicator: IndicatorAdminListItem) {
  return {
    // The first column is a row header, which GOV.UK sets bold; the names read as plain text.
    name: (
      <span className="govuk-!-font-weight-regular">
        <A href={indicatorOverviewPath(indicator.id)}>{indicator.name}</A>
      </span>
    ),
    teamName: indicator.teamName,
    createdBy: indicator.createdBy,
    updatedAt: <time dateTime={indicator.updatedAt}>{formatDate(indicator.updatedAt)}</time>,
    lastEditedBy: indicator.lastEditedBy,
    publishingDate: <PublishingDateCell indicator={indicator} />,
    // The column headers name the statuses, and screen readers announce them per cell.
    indicatorStatus: (
      <StatusTag type="indicator" status={indicator.indicatorStatus} labelled={false} />
    ),
    publishingStatus: (
      <StatusTag
        type="publishing"
        indicatorStatus={indicator.indicatorStatus}
        draftStatus={indicator.draftStatus}
        draftSubmissionStatus={indicator.draftSubmissionStatus}
        draftResponseKind={indicator.draftResponseKind}
        draftUpdateDecision={indicator.draftUpdateDecision}
        labelled={false}
      />
    ),
  };
}
