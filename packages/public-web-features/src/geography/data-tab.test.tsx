// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { indicatorDetail, selected } from '../indicator/view.testing.ts';
import { EMPTY_SEARCH_STATE } from '../search/url.ts';
import { topicDataKey } from '../topic/filters.ts';
import { topicDataTableModel } from '../topic/table-models.ts';
import { DataTab } from './data-tab.tsx';

afterEach(cleanup);

function show(england = false) {
  const area = {
    code: england ? 'E92000001' : 'E06000052',
    name: england ? 'England' : 'Cornwall',
    type: england ? 'country' : 'lower-tier local authority',
    caption: england ? 'Country' : 'Lower-tier local authority',
    council: england ? undefined : ('lower' as const),
  };
  const pathname = `/geography/${area.code}`;
  const search =
    '?tier=lower&tab-geography=data&t=diabetes&sort=trend-desc&ga=E12000009&geo=Local+authorities';
  const entry = { ...selected(), detail: indicatorDetail() };
  if (england) entry.areaData = entry.areaData.filter(({ areaCode }) => areaCode === area.code);
  const data = {
    dataKey: topicDataKey({ pathname, search }, 'geography'),
    sort: 'trend-desc' as const,
    total: 15,
    page: 1,
    limit: 10,
    table: topicDataTableModel([entry], null),
    search: {
      ...EMPTY_SEARCH_STATE,
      topics: ['diabetes'],
      facets: {
        topics: [{ slug: 'diabetes', title: 'Diabetes' }],
        sources: ['NHS'],
        yearTypes: [],
        valueTypes: [],
        classifications: [
          { dimension: 'framework', slug: 'phof', name: 'PHOF' },
          { dimension: 'population', slug: 'children', name: 'Children' },
        ],
      },
    },
  };
  const router = createMemoryRouter(
    [{ path: pathname, element: <DataTab area={area} data={data} /> }],
    { initialEntries: [pathname + search] },
  );
  render(<RouterProvider router={router} />);
}

it('offers indicator filters and comparison columns without geography or subtopic choices', () => {
  using format = vi.spyOn(Number.prototype, 'toLocaleString');
  show();
  expect(document.querySelector('tbody a')?.getAttribute('href')).toContain(
    '?as=E06000052&tier-E06000052=lower',
  );
  expect(
    format.mock.calls.some(
      (args, i) => Number(format.mock.contexts[i]) === 15 && args[0] === 'en-GB',
    ),
  ).toBe(true);
  for (const name of [
    'Topics and types',
    'Frameworks and programmes',
    'Populations and inequalities',
    'About the data',
    'Years the data covers',
    'Last updated',
  ])
    expect(screen.getByRole('button', { name })).toBeTruthy();
  expect(screen.queryByText(/Choose geographies/i)).toBeNull();
  expect(screen.queryByText(/Subtopic/i)).toBeNull();
  expect(screen.getByText(/^Trend sorting uses the trend for Cornwall\./)).toBeTruthy();
  for (const form of document.forms) {
    const fields = new FormData(form);
    expect(fields.get('tier')).toBe('lower');
    expect(fields.get('tab-geography')).toBe('data');
    expect(fields.has('ga')).toBe(false);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Table columns' }));
  expect(screen.getByLabelText('Compared with England')).toBeTruthy();
  expect(screen.getByLabelText('Minimum/Maximum values')).toBeTruthy();
  expect(screen.getByLabelText('25th/75th percentiles')).toBeTruthy();
  fireEvent.click(screen.getByText('Download or share data'));
  const link = (name: string) => new URL(screen.getByText(name).closest('a')?.href ?? '');
  const filtered = link('Download filtered data (CSV)');
  expect(filtered.pathname).toBe('/geography/E06000052/table.csv');
  expect(filtered.searchParams.get('t')).toBe('diabetes');
  expect(filtered.searchParams.get('tier')).toBe('lower');
  const all = link('Download all data (CSV)');
  expect(all.searchParams.has('t')).toBe(false);
  expect(all.searchParams.get('tier')).toBe('lower');
  expect(all.searchParams.get('columns-topic')).toContain('percentiles');
  const next = document.querySelector<HTMLAnchorElement>('a[href*="page=2"]');
  expect(next?.href).toContain('tier=lower');
  expect(next?.href).toContain('t=diabetes');
  expect(next?.hash).toBe('#geography-data');
});

it('offers only England columns even if another area is in the query', () => {
  show(true);
  fireEvent.click(screen.getByRole('button', { name: 'Table columns' }));
  expect(screen.getByLabelText('Data last updated')).toBeTruthy();
  expect(screen.queryByLabelText('Compared with England')).toBeNull();
  expect(screen.queryByLabelText('Minimum/Maximum values')).toBeNull();
});
