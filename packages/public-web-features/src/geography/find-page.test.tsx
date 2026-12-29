// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { FindGeographyData } from './find-loader.ts';
import { FindGeographyPage } from './find-page.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function page(overrides: Partial<FindGeographyData> = {}) {
  const load = vi.fn();
  render(
    <MemoryRouter>
      <FindGeographyPage
        query=""
        groups={[]}
        result={null}
        {...overrides}
        load={load}
        cancel={vi.fn()}
        matches={undefined}
      />
    </MemoryRouter>,
  );
  return load;
}

it('offers independent GET forms, an England link and debounced name search', () => {
  vi.useFakeTimers();
  const load = page();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Find data for a geography');
  const input = screen.getByRole('searchbox', { name: 'Search for a geography' });
  const postcode = screen.getByLabelText('Postcode');
  expect(input.closest('form')).not.toBe(postcode.closest('form'));
  for (const field of [input, postcode]) {
    expect(field.closest('form')?.getAttribute('action')).toBe('/geography');
    expect(field.closest('form')?.method).toBe('get');
  }
  expect(screen.getByRole('link', { name: 'England' }).getAttribute('href')).toBe(
    '/geography/E92000001',
  );
  fireEvent.change(input, { target: { value: 'sou' } });
  fireEvent.change(input, { target: { value: 'South West' } });
  expect(load).not.toHaveBeenCalled();
  vi.advanceTimersByTime(300);
  expect(load).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('?q=South%20West'));
});

it('opens search matches and announces the total before the cap', () => {
  page({
    query: 'a',
    groups: [
      {
        name: 'Lower-tier local authorities',
        areas: [{ name: 'Cornwall', code: 'E06000052' }],
        total: 234,
      },
    ],
  });
  expect(screen.getByText('Lower-tier local authorities').closest('details')?.open).toBe(true);
  expect(screen.getByText('234 geographies found').getAttribute('aria-live')).toBe('polite');
  expect(screen.getByText('Showing the first 100 of 234. Search to narrow the list.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Cornwall' }).getAttribute('href')).toBe(
    '/geography/E06000052?tier=lower',
  );
});

it('links the summary to the invalid field and its inline error', () => {
  page({ result: { postcode: 'TR11', error: 'Enter a full UK postcode, like TR11 3PX' } });
  expect(document.title).toMatch(/^Error: Find data for a geography/);
  const input = screen.getByLabelText('Postcode');
  expect(within(screen.getByRole('alert')).getByRole('link').getAttribute('href')).toBe(
    `#${input.id}`,
  );
  expect(input.getAttribute('aria-describedby')).toBe('postcode-hint postcode-error');
  expect(document.getElementById('postcode-error')?.textContent).toBe(
    'Error: Enter a full UK postcode, like TR11 3PX',
  );
});

it('focuses an unknown postcode outcome without a validation error', () => {
  page({ result: { postcode: 'ZZ1 1ZZ' } });
  expect(document.activeElement?.textContent).toBe('We could not find any areas for ZZ1 1ZZ');
  expect(screen.getByText(/only covers postcodes in England/)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/Royal Mail/)).toBeNull();
});

it('links both occurrences of a unitary council in the postcode table', () => {
  const area = { code: 'E06000052', name: 'Cornwall' };
  page({
    result: {
      postcode: 'TR11 3PX',
      rows: [
        { ...area, group: 'Upper-tier local authorities', label: 'Upper-tier local authority' },
        { ...area, group: 'Lower-tier local authorities', label: 'Lower-tier local authority' },
      ],
    },
  });
  expect(document.activeElement?.textContent).toBe('Geographies available for TR11 3PX');
  const table = within(screen.getByRole('table'));
  expect(table.getAllByRole('columnheader').map((el) => el.textContent)).toEqual([
    'Geography type',
    'Area',
  ]);
  expect(
    table.getAllByRole('link', { name: 'Cornwall' }).map((el) => el.getAttribute('href')),
  ).toEqual(['/geography/E06000052', '/geography/E06000052?tier=lower']);
  const credits = screen.getByText(/^Source: Office for National Statistics/).textContent;
  expect(credits).toContain('Contains OS data © Crown copyright and database right 2026');
  expect(credits).toContain('Contains Royal Mail data © Royal Mail copyright');
});

it('includes the submit button and links inside native disclosures in the server HTML', () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <FindGeographyPage
        query=""
        groups={[
          {
            name: 'Statistical regions',
            total: 1,
            areas: [{ code: 'E12000009', name: 'South West' }],
          },
        ]}
        result={null}
        load={vi.fn()}
        cancel={vi.fn()}
        matches={undefined}
      />
    </MemoryRouter>,
  );
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelector('form button[type=submit]')?.textContent).toBe('Find geographies');
  expect(doc.querySelector('details:not([open]) summary')?.textContent).toBe('Statistical regions');
  expect(doc.querySelector('details a')?.getAttribute('href')).toBe('/geography/E12000009');
});

it('offers a retry instead of empty results for failed sections', () => {
  page({ groups: null, result: { postcode: 'TR11 3PX', failed: true } });
  expect(screen.getAllByRole('link', { name: 'Try again' })).toHaveLength(2);
  expect(screen.queryByText(/No geographies match/)).toBeNull();
  expect(screen.queryByText(/could not find any areas/)).toBeNull();
});
