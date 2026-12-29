// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it } from 'vitest';
import { EMPTY_SEARCH_STATE } from '../search/url.ts';
import { GeographyPage } from './detail-page.tsx';
import { Overview } from './overview.tsx';
import type { GeographyOverview } from './overview-loader.ts';
import { PopulationTable } from './population-table.tsx';

afterEach(cleanup);

const overview: GeographyOverview = {
  trends: {
    total: 0,
    better: 0,
    worse: 0,
    unchanged: 0,
    increasing: 0,
    decreasing: 0,
    unavailable: 0,
  },
  interest: null,
  population: null,
  neighbours: [],
};
const cornwall = {
  code: 'E06000052',
  name: 'Cornwall',
  caption: 'Lower-tier local authority',
  council: 'lower' as const,
  type: 'lower-tier local authority',
};

it('shows the geography, breadcrumb and both unavailable states', () => {
  const area = {
    code: 'E54000001',
    name: 'Devon',
    caption: 'Integrated care board (ICB)',
    council: 'upper' as const,
    type: 'integrated care board',
  };
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <GeographyPage
          area={area}
          overview={overview}
          content={{
            total: 0,
            limit: 10,
            page: 1,
            sort: 'name-asc',
            dataKey: '',
            search: {
              ...EMPTY_SEARCH_STATE,
              facets: {
                topics: [],
                classifications: [],
                sources: [],
                valueTypes: [],
                yearTypes: [],
              },
            },
            table: { kind: 'data', compared: false, areas: [], rows: [] },
          }}
        />
      ),
    },
  ]);
  render(<RouterProvider router={router} />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(area.caption);
  expect(screen.getByText('Indicators with data for Devon (integrated care board).')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Find data for a geography' }).getAttribute('href')).toBe(
    '/geography',
  );
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Overview', 'Data']);
  expect(screen.getByText('Population by age and sex is not available for Devon.')).toBeTruthy();
  expect(screen.queryByRole('application')).toBeNull();
  expect(screen.getByText('There are no indicators with data for Devon.')).toBeTruthy();
});

it('renders numeric columns on the server and excludes comparator columns for England', () => {
  const html = renderToString(
    <PopulationTable
      population={{
        year: '2024',
        name: 'England',
        title: 'Resident population',
        source: 'Office for National Statistics',
        summary: '',
        hasEngland: false,
        rows: [
          {
            age: '5 to 9',
            male: 12345,
            female: 12340,
            malePct: '2.20',
            femalePct: '2.19',
            englandMale: undefined,
            englandFemale: undefined,
          },
        ],
      }}
    />,
  );
  expect(html).toContain('Resident population of England by age band and sex, 2024');
  expect(html).toContain('12,345');
  expect(html).toContain('2.20');
  expect(html).not.toContain('England female');
  expect(html.match(/scope="col"/g)).toHaveLength(5);
});

it('labels the GP pyramid, table and attribution with the population and period', () => {
  const population = {
    name: 'Devon',
    year: '2025',
    title: 'GP registered population',
    source: 'NHS England, Patients Registered at a GP Practice',
    summary: '',
    hasEngland: false,
    rows: [],
  };
  const html = renderToStaticMarkup(
    <Overview area={{ ...cornwall, name: 'Devon' }} overview={{ ...overview, population }} />,
  );
  expect(html).toContain('GP registered population by age and sex');
  expect(html).toContain('GP registered population pyramid for Devon, 2025');
  expect(html).toContain('GP registered population of Devon by age band and sex, 2025');
  expect(html).toContain('Source: NHS England, Patients Registered at a GP Practice 2025');
});

it('counts the indicators and their trends, and links to them in the same tier', () => {
  const trends = { ...overview.trends, total: 14, better: 2, unavailable: 12 };
  render(
    <MemoryRouter>
      <Overview area={cornwall} overview={{ ...overview, trends }} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { name: 'Cornwall has 14 indicators in total' })).toBeTruthy();
  const dataTab = '/geography/E06000052?tier=lower&tab-geography=data';
  const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
  expect(href('View all indicators for Cornwall')).toBe(dataTab);
  expect(href('2 are getting better')).toBe(`${dataTab}&sort=trend-better`);
  expect(screen.queryByRole('link', { name: '0 are getting worse' })).toBeNull();
});

it('lists the statistical neighbours in order, each linking to its page', () => {
  const neighbours = [
    { code: 'E10000008', name: 'Devon' },
    { code: 'E06000066', name: 'Somerset' },
  ];
  render(
    <MemoryRouter>
      <Overview area={{ ...cornwall, council: 'upper' }} overview={{ ...overview, neighbours }} />
    </MemoryRouter>,
  );
  expect(
    screen.getAllByRole('listitem').map((item) => item.querySelector('a')?.getAttribute('href')),
  ).toEqual(['/geography/E10000008', '/geography/E06000066']);
});
