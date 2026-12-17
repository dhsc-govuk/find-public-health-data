// @vitest-environment jsdom
import { type IndicatorSort, indicatorSortValue } from '@fphd/internal-api-features/contract';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { SortableTable } from './sortable-table.tsx';

afterEach(cleanup);

const headings = { name: 'Indicator name', team: 'Team', reviewers: 'Assigned reviewers' };

function renderTable(sort: IndicatorSort | undefined) {
  return render(
    <MemoryRouter>
      <SortableTable
        name="Indicators"
        ownOrder="most recently edited first"
        headings={headings}
        keys={['name', 'team', 'reviewers']}
        sortColumns={{ name: 'name', team: 'team' }}
        rows={[
          { id: 'one', cells: { name: 'Life expectancy', team: 'Team A', reviewers: 'Jamie' } },
        ]}
        sort={sort}
        sortHref={(next) => `/dashboard?sort=${indicatorSortValue(next)}`}
      />
    </MemoryRouter>,
  );
}

function header(name: string) {
  return screen.getByRole('columnheader', { name });
}

function linkFor(name: string) {
  return screen.getByRole('link', { name }).getAttribute('href');
}

describe('SortableTable', () => {
  it('names the table by its own order while no column sorts it', () => {
    renderTable(undefined);

    expect(screen.getByRole('table', { name: 'Indicators, most recently edited first' }));
    expect(header('Indicator name').getAttribute('aria-sort')).toBe('none');
    expect(header('Team').getAttribute('aria-sort')).toBe('none');
  });

  it('links each sortable heading to its column sorted ascending', () => {
    renderTable(undefined);

    expect(linkFor('Indicator name')).toBe('/dashboard?sort=name');
    expect(linkFor('Team')).toBe('/dashboard?sort=team');
  });

  it('marks the sorted column ascending, and links it to the descending sort', () => {
    renderTable({ column: 'team', descending: false });

    expect(screen.getByRole('table', { name: 'Indicators, sorted by team, ascending' }));
    expect(header('Team').getAttribute('aria-sort')).toBe('ascending');
    expect(header('Indicator name').getAttribute('aria-sort')).toBe('none');
    expect(linkFor('Team')).toBe('/dashboard?sort=team_desc');
  });

  it('marks the sorted column descending, and links it back to the ascending sort', () => {
    renderTable({ column: 'team', descending: true });

    expect(screen.getByRole('table', { name: 'Indicators, sorted by team, descending' }));
    expect(header('Team').getAttribute('aria-sort')).toBe('descending');
    expect(linkFor('Team')).toBe('/dashboard?sort=team');
  });

  it('leaves a column that cannot be sorted as a plain heading', () => {
    renderTable(undefined);

    expect(header('Assigned reviewers').hasAttribute('aria-sort')).toBe(false);
    expect(screen.queryByRole('link', { name: 'Assigned reviewers' })).toBeNull();
  });

  it('makes the first cell of each row its header', () => {
    renderTable(undefined);

    expect(screen.getByRole('rowheader', { name: 'Life expectancy' })).toBeTruthy();
  });
});
