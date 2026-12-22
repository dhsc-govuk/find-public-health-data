// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import type { DataTableUpdateValues } from './update-form.ts';
import { DataTableUpdatePage } from './update-page.tsx';

afterEach(cleanup);

const QUESTION = 'What data table update do you need to make?';

function renderPage(
  values: DataTableUpdateValues = { dataTableUpdate: '', updateKind: [] },
  fieldErrors: Parameters<typeof DataTableUpdatePage>[0]['fieldErrors'] = {},
) {
  return render(
    <MemoryRouter>
      <DataTableUpdatePage fieldErrors={fieldErrors} formError={undefined} values={values} />
    </MemoryRouter>,
  );
}

describe('DataTableUpdatePage', () => {
  it('asks its question as the heading, with nothing chosen', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: QUESTION })).toBeTruthy();
    expect(
      screen
        .getAllByRole('radio')
        .map((radio) => (radio as HTMLInputElement).labels?.[0]?.textContent),
    ).toEqual(['Add, revise or correct data', 'Replace all existing data']);
    const kinds = within(screen.getByRole('group', { name: 'Select all that apply' }));
    expect(
      kinds
        .getAllByRole('checkbox')
        .map((box) => (box as HTMLInputElement).labels?.[0]?.textContent),
    ).toEqual(['Add new data', 'Revise existing data', 'Correct existing data']);
    expect(document.querySelectorAll('input:checked')).toHaveLength(0);
  });

  it('shows the kinds chosen before', () => {
    renderPage({ dataTableUpdate: 'part', updateKind: ['revise'] });

    expect(
      [...document.querySelectorAll<HTMLInputElement>('input:checked')].map(({ value }) => value),
    ).toEqual(['part', 'revise']);
  });

  it('links its error to the first of the kinds', () => {
    const message = 'Select at least one type of data table update';
    renderPage({ dataTableUpdate: 'part', updateKind: [] }, { updateKind: message });

    const href = screen.getByRole('link', { name: message }).getAttribute('href');
    expect(document.querySelector(href ?? '')?.getAttribute('value')).toBe('add');
  });
});
