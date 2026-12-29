// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it } from 'vitest';
import { GeographyPage } from './detail-page.tsx';
import { Overview } from './overview.tsx';
import { PopulationTable } from './population-table.tsx';

afterEach(cleanup);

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
          overview={null}
          content={{
            total: 0,
            limit: 10,
            page: 1,
            sort: 'name-asc',
            query: '',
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
  const html = renderToStaticMarkup(<Overview name="Devon" population={population} />);
  expect(html).toContain('GP registered population by age and sex');
  expect(html).toContain('GP registered population pyramid for Devon, 2025');
  expect(html).toContain('GP registered population of Devon by age band and sex, 2025');
  expect(html).toContain('Source: NHS England, Patients Registered at a GP Practice 2025');
});
