// @vitest-environment jsdom
import { TEAM_IDS } from '@fphd/auth';
import {
  type IndicatorAdminListItem,
  type IndicatorSort,
  indicatorSortValue,
} from '@fphd/internal-api-features/contract';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { AssignedTable, ReviewTable, UnassignedTable } from './under-review-tables.tsx';

afterEach(cleanup);

function sortHref(sort: IndicatorSort) {
  return `/dashboard?sort=${indicatorSortValue(sort)}`;
}

const submitted: IndicatorAdminListItem = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b',
  name: 'Life expectancy at birth',
  teamId: TEAM_IDS.teamA,
  teamName: 'Team A',
  createdBy: 'Sam Taylor',
  updatedAt: '2026-08-04T23:30:00.000Z',
  lastEditedBy: 'Casey Patel',
  indicatorStatus: 'new',
  draftStatus: 'draft',
  draftLocked: true,
  draftSubmissionStatus: 'submitted',
  draftResponseKind: null,
  draftUpdateDecision: null,
  draftReviewers: [],
  draftScheduledPublishAt: null,
  draftFastTracked: false,
  publishedAt: null,
};

const inReview: IndicatorAdminListItem = {
  ...submitted,
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5c',
  name: 'Smoking prevalence',
  draftSubmissionStatus: 'in_review',
  draftReviewers: [
    { id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4aa1', name: 'Jamie Evans' },
    { id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4aa2', name: 'Morgan Hughes' },
  ],
};

// The indicator links read router state.
function renderUnassigned(indicators = [submitted]) {
  return render(
    <MemoryRouter>
      <UnassignedTable indicators={indicators} sort={undefined} sortHref={sortHref} />
    </MemoryRouter>,
  );
}

function renderAssigned(indicators = [inReview]) {
  return render(
    <MemoryRouter>
      <AssignedTable indicators={indicators} sort={undefined} sortHref={sortHref} />
    </MemoryRouter>,
  );
}

function headingsOf(name: string) {
  const headings = screen.getByRole('table', { name }).querySelectorAll('th[scope="col"]');
  return [...headings].map((heading) => heading.textContent);
}

function cellsOf(indicatorName: string) {
  const row = screen.getByRole('rowheader', { name: indicatorName }).closest('tr');
  return [...(row?.querySelectorAll('td') ?? [])];
}

describe('UnassignedTable', () => {
  it('lists the unassigned indicators with the dashboard columns', () => {
    renderUnassigned();

    expect(headingsOf('Unassigned indicators, oldest submission first')).toEqual([
      'Indicator name',
      'Team',
      'Created by',
      'Last edited',
      'Last edited by',
      'Publishing date',
      'Indicator status',
      'Publishing status',
    ]);
    expect(cellsOf('Life expectancy at birth').map((cell) => cell.textContent)).toEqual([
      'Team A',
      'Sam Taylor',
      '5 Aug 2026',
      'Casey Patel',
      'Not entered yet',
      'New',
      'Pending review',
    ]);
  });

  it.each([
    [
      'a proposed date, fast-tracked',
      { draftScheduledPublishAt: '2027-01-11T00:00:00.000Z', draftFastTracked: true },
      '11 January 2027 (proposed, fast-tracked)',
    ],
    [
      'a proposed date',
      { draftScheduledPublishAt: '2027-01-11T00:00:00.000Z' },
      '11 January 2027 (proposed)',
    ],
  ])('shows %s in the Publishing date column', (_, publishing, shown) => {
    renderUnassigned([{ ...submitted, ...publishing }]);

    expect(cellsOf('Life expectancy at birth')[4]?.textContent).toBe(shown);
  });

  it('links each indicator to its overview, where its reviewers are assigned', () => {
    renderUnassigned();

    expect(
      screen.getByRole('link', { name: 'Life expectancy at birth' }).getAttribute('href'),
    ).toBe(`/dashboard/indicators/${submitted.id}`);
  });

  it('says so when no indicator waits for reviewers', () => {
    renderUnassigned([]);

    expect(screen.getByText('No unassigned indicators')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('AssignedTable', () => {
  it('lists the assigned indicators with their reviewers after the name', () => {
    renderAssigned();

    expect(headingsOf('Assigned indicators, oldest submission first')).toEqual([
      'Indicator name',
      'Assigned reviewers',
      'Team',
      'Created by',
      'Last edited',
      'Last edited by',
      'Publishing date',
      'Indicator status',
      'Publishing status',
    ]);

    const [reviewers, ...rest] = cellsOf('Smoking prevalence');

    expect(
      [...(reviewers?.querySelectorAll('li') ?? [])].map((reviewer) => reviewer.textContent),
    ).toEqual(['Jamie Evans', 'Morgan Hughes']);
    expect(rest.at(-1)?.textContent).toBe('Pending review');
  });

  it('links each indicator to its overview, where its reviewers are changed', () => {
    renderAssigned();

    expect(screen.getByRole('link', { name: 'Smoking prevalence' }).getAttribute('href')).toBe(
      `/dashboard/indicators/${inReview.id}`,
    );
  });

  it('sorts by the first reviewer and by the publishing status from their headings', () => {
    renderAssigned();

    const sortLink = (heading: string) =>
      screen.getByRole('columnheader', { name: heading }).querySelector('a')?.getAttribute('href');

    expect(sortLink('Assigned reviewers')).toBe('/dashboard?sort=reviewer');
    expect(sortLink('Publishing status')).toBe('/dashboard?sort=pubstatus');
  });

  it('says so when no indicator is in review', () => {
    renderAssigned([]);

    expect(screen.getByText('No assigned indicators')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('ReviewTable', () => {
  function renderReviewTable(indicators: IndicatorAdminListItem[]) {
    return render(
      <MemoryRouter>
        <ReviewTable indicators={indicators} sort={undefined} sortHref={sortHref} />
      </MemoryRouter>,
    );
  }

  it("lists the reviewer's indicators with the Assigned indicators table's columns", () => {
    renderReviewTable([inReview]);

    expect(headingsOf('Indicators to review, oldest submission first')).toEqual([
      'Indicator name',
      'Assigned reviewers',
      'Team',
      'Created by',
      'Last edited',
      'Last edited by',
      'Publishing date',
      'Indicator status',
      'Publishing status',
    ]);

    const [reviewers, ...rest] = cellsOf('Smoking prevalence');

    expect(
      [...(reviewers?.querySelectorAll('li') ?? [])].map((reviewer) => reviewer.textContent),
    ).toEqual(['Jamie Evans', 'Morgan Hughes']);
    expect(rest.map((cell) => cell.textContent)).toEqual([
      'Team A',
      'Sam Taylor',
      '5 Aug 2026',
      'Casey Patel',
      'Not entered yet',
      'New',
      'Pending review',
    ]);
    expect(screen.getByRole('link', { name: 'Smoking prevalence' }).getAttribute('href')).toBe(
      `/dashboard/indicators/${inReview.id}`,
    );
  });

  it('says so when no indicator is assigned', () => {
    renderReviewTable([]);

    expect(screen.getByText('No assigned indicators under review')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
