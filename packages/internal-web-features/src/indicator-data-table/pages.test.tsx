// @vitest-environment jsdom

import { DATA_TABLE_MAX_BYTES, DATA_TABLE_MESSAGES } from '@fphd/internal-api-features/contract';
import { serviceName } from '@fphd/ui';
import type { DataUpdateKind } from '@fphd/utils/data-update';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRoutesStub, Link, MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RELATED_GUIDANCE_LINK } from '../testing.ts';
import { BATCH, CHANGES, DATA_TABLE, FILTERS, ROW } from './check-data.testing.ts';
import { DATA_TABLE_CHANGED } from './check-loader.ts';
import type { DataTableProblem } from './loader.ts';
import {
  CheckDataTablePage,
  DataTableProblemsPage,
  pageLinks,
  UploadDataTablePage,
} from './pages.tsx';

afterEach(cleanup);

// What the document's inline script sets in a browser GOV.UK Frontend supports.
beforeEach(() => {
  document.body.classList.add('govuk-frontend-supported');
});

const ID = '00000000-0000-7000-8000-000000000001';

function renderUpload(props: Partial<Parameters<typeof UploadDataTablePage>[0]> = {}) {
  return render(
    <MemoryRouter initialEntries={[`/publish/indicators/${ID}/data-table`]}>
      <UploadDataTablePage id={ID} updateKinds={[]} {...props} />
    </MemoryRouter>,
  );
}

function fileField() {
  return screen.getByLabelText('Upload indicator data table') as HTMLInputElement;
}

/** Chooses a file, as the browser's picker would; `size` stands in for a file too big to make. */
function chooseFile(name: string, content = 'area_code\n', size?: number) {
  const file = new File([content], name, { type: 'text/csv' });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  Object.defineProperty(fileField(), 'files', { value: [file], configurable: true });
}

/** Submits the form, answering whether the browser would go on to send it. */
function submit(): boolean {
  return fireEvent.submit(fileField().closest('form') as HTMLFormElement);
}

describe('UploadDataTablePage', () => {
  it('asks for the file with the heading as its label', () => {
    renderUpload();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Upload indicator data table' }),
    ).toBeTruthy();
    expect(fileField().type).toBe('file');
    expect(fileField().name).toBe('dataTable');
    expect(fileField().className).toBe('govuk-file-upload');
  });

  it('links to the data table format guidance between the heading and the field', () => {
    renderUpload();
    const link = screen.getByRole('link', { name: RELATED_GUIDANCE_LINK });

    expect(link.getAttribute('href')).toBe('/publish/guidance#data-table-format');
    expect(link.getAttribute('target')).toBe('_blank');
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      link.compareDocumentPosition(fileField()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('says which kinds of update were chosen, with a link to change them', () => {
    renderUpload({ updateKinds: ['add', 'revise'] });

    expect(screen.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
      'add new data',
      'revise existing data',
    ]);
    expect(
      screen
        .getByRole('link', { name: 'Change the type of data table update' })
        .getAttribute('href'),
    ).toBe(`/publish/indicators/${ID}/data-table/update?updateKinds=add.revise`);
  });

  it('says that an update keeps only the last file uploaded', () => {
    renderUpload({ updateKinds: ['add'] });

    expect(
      screen.getByText(
        'Put all your changes in one file. It will replace any file you have already uploaded for this update.',
      ),
    ).toBeTruthy();
  });

  it('says nothing about an update for a new indicator', () => {
    renderUpload();

    expect(screen.queryByText('You chose to:')).toBeNull();
    expect(screen.queryByText(/^Put all your changes in one file/)).toBeNull();
    expect(screen.queryByRole('link', { name: /^Change the type/ })).toBeNull();
  });

  it('posts the file as a multipart form to its own page, with Continue', () => {
    renderUpload();

    const form = fileField().closest('form');
    expect(form?.getAttribute('method')).toBe('post');
    expect(form?.getAttribute('enctype')).toBe('multipart/form-data');
    expect(form?.getAttribute('action')).toBeNull();
    expect(within(form as HTMLElement).getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('marks the field and lists the error when the file was refused', () => {
    renderUpload({ fieldErrors: { dataTable: 'The selected file must be a CSV' } });

    expect(document.title).toBe(`Error: Upload indicator data table - ${serviceName} - GOV.UK`);
    expect(
      within(screen.getByRole('alert')).getByRole('link', {
        name: 'The selected file must be a CSV',
      }),
    ).toBeTruthy();
    expect(fileField().className).toContain('govuk-file-upload--error');
    expect(fileField().getAttribute('aria-describedby')).toBe('dataTable-error');
    expect(document.getElementById('dataTable-error')?.textContent).toContain(
      'The selected file must be a CSV',
    );
  });

  it('says nothing about progress until Continue is pressed, then says the upload is under way', () => {
    renderUpload();

    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    chooseFile('data.csv');
    submit();

    expect(status.textContent).toBe(
      'Uploading and checking your data table. This can take up to a minute.',
    );
  });

  it('sends a file once, ignoring Continue while the upload is under way', () => {
    renderUpload();
    chooseFile('data.csv');

    expect(submit()).toBe(true);
    expect(submit()).toBe(false);
    expect(submit()).toBe(false);
  });

  it('leaves Continue without the one-second debounce, as the form ignores repeat presses itself', () => {
    renderUpload();

    expect(
      screen.getByRole('button', { name: 'Continue' }).getAttribute('data-prevent-double-click'),
    ).toBeNull();
  });

  it('sends again once the browser restores the page from its cache on Back', () => {
    renderUpload();
    chooseFile('data.csv');
    submit();

    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));

    expect(screen.getByRole('status').textContent).toBe('');
    expect(submit()).toBe(true);
  });

  it('sends again once another file is chosen, as after the browser stops the upload', () => {
    renderUpload();
    chooseFile('data.csv');
    submit();

    chooseFile('corrected.csv');
    fireEvent.change(fileField());

    expect(screen.getByRole('status').textContent).toBe('');
    expect(submit()).toBe(true);
  });

  it('steers the file picker to CSV files', () => {
    renderUpload();

    expect(fileField().getAttribute('accept')).toBe('.csv');
  });

  it.each([
    ['no file is chosen', undefined, DATA_TABLE_MESSAGES.missing],
    ['the file is not a CSV', () => chooseFile('data.xlsx'), DATA_TABLE_MESSAGES.notCsv],
    ['the file is empty', () => chooseFile('data.csv', ''), DATA_TABLE_MESSAGES.empty],
    [
      'the file is over the limit',
      () => chooseFile('data.csv', 'a', DATA_TABLE_MAX_BYTES + 1),
      DATA_TABLE_MESSAGES.tooLarge,
    ],
  ])(
    'refuses without sending anything when %s, as the server would',
    async (_case, choose, message) => {
      renderUpload();
      choose?.();

      expect(submit()).toBe(false);

      const summary = await screen.findByRole('alert');
      expect(within(summary).getByRole('link', { name: message })).toBeTruthy();
      expect(document.getElementById('dataTable-error')?.textContent).toContain(message);
      expect(fileField().className).toContain('govuk-file-upload--error');
      expect(document.title).toBe(`Error: Upload indicator data table - ${serviceName} - GOV.UK`);
      expect(screen.getByRole('status').textContent).toBe('');
      await waitFor(() =>
        expect(document.activeElement).toBe(summary.closest('.govuk-error-summary')),
      );
    },
  );

  it('shows the latest refusal in place of an earlier one', async () => {
    renderUpload({ fieldErrors: { dataTable: DATA_TABLE_MESSAGES.empty } });
    chooseFile('data.xlsx');

    submit();

    const summary = await screen.findByRole('alert');
    expect(
      within(summary)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([DATA_TABLE_MESSAGES.notCsv]);
  });

  it('sends an acceptable file, clearing the refusal and saying the upload is under way', () => {
    renderUpload();
    submit();
    chooseFile('data.csv');

    expect(submit()).toBe(true);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(fileField().className).not.toContain('govuk-file-upload--error');
    expect(screen.getByRole('status').textContent).toContain('Uploading and checking');
  });
});

function renderProblems(problems: DataTableProblem[], updateKinds: DataUpdateKind[] = []) {
  return render(
    <MemoryRouter initialEntries={[`/publish/indicators/${ID}/data-table/problems`]}>
      <DataTableProblemsPage id={ID} problems={problems} updateKinds={updateKinds} />
    </MemoryRouter>,
  );
}

/** Each body row's cells as text. */
function rows() {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((tableRow) => [...tableRow.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

describe('DataTableProblemsPage', () => {
  it('heads a table of problems, details and actions', () => {
    renderProblems([{ code: 'no_rows', items: [], count: 1 }]);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'There is a problem with the indicator data table you uploaded',
      }),
    ).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Problem',
      'Detail',
      'Actions',
    ]);
  });

  it('links back to the kinds of update chosen, and to the upload with them', () => {
    renderProblems(
      [{ code: 'existing_rows', items: ['E92000001, 2025'], count: 1 }],
      ['add', 'revise'],
    );

    expect(
      screen
        .getByRole('link', { name: 'change the type of data table update you want to make' })
        .getAttribute('href'),
    ).toBe(`/publish/indicators/${ID}/data-table/update?updateKinds=add.revise`);
    expect(
      screen
        .getByRole('button', { name: 'Upload different or corrected data table' })
        .getAttribute('href'),
    ).toBe(`/publish/indicators/${ID}/data-table?updateKinds=add.revise`);
  });

  it('gives each missing column a row of its own', () => {
    renderProblems([{ code: 'missing_column', items: ['period_start', 'value'], count: 2 }]);

    expect(rows().map(([problem]) => problem)).toEqual([
      'period_start column missing',
      'value column missing',
    ]);
    expect(rows()[0]?.[1]).toBe(
      'Data table either:does not contain a period_start columnhas a period_start column with a non-standard heading',
    );
  });

  it('lists the unmatched codes with how many instances there are and what to check', () => {
    renderProblems([{ code: 'unmatched_area_codes', items: ['E92000000', 'E93000000'], count: 2 }]);

    expect(rows()).toEqual([
      [
        'Area codes could not be matched to reference data',
        'There are 2 instances of area codes in your data table that could not be matched to the reference data:E92000000E93000000',
        'You should either:check you uploaded the correct data tablecheck the reference data codes you intendedfix the data table and re-upload it',
      ],
    ]);
  });

  it('says the examples are some of them when there are more than it lists', () => {
    renderProblems([{ code: 'invalid_numbers', items: ['4', '9'], count: 1234 }]);

    expect(rows()[0]?.[1]).toBe(
      'There are 1,234 rows in your data table with a number that could not be read, such as one with a thousands separator, a unit or words, including:row 4row 9',
    );
  });

  it('speaks of one in the singular', () => {
    renderProblems([{ code: 'duplicate_rows', items: ['7'], count: 1 }]);

    expect(rows()[0]?.[1]).toBe(
      'There is 1 row in your data table with the same area code, period, sex, age and category as an earlier row:row 7',
    );
  });

  it('names a column heading that is blank', () => {
    renderProblems([{ code: 'unrecognised_columns', items: ['', 'period'], count: 2 }]);

    expect(rows()[0]?.[1]).toContain('(no heading)period');
  });

  it('tells a category column without its partner from rows without one', () => {
    renderProblems([{ code: 'unpaired_category', items: [], count: 1 }]);

    expect(rows()[0]?.[1]).toBe(
      'Your data table has a category_type column without a category column, or a category column without a category_type column.',
    );
  });

  it('describes the facts that an update cannot add, and how to change the update', () => {
    renderProblems([
      { code: 'existing_rows', items: ['E92000001, 2025, Persons, All ages'], count: 312 },
    ]);

    expect(rows()).toEqual([
      [
        'Data table contains data values that are already in the indicator',
        'You chose only ‘Add new data’, but 312 facts in your data table already exist in the indicator, including:E92000001, 2025, Persons, All ages',
        'You should either:check you uploaded the correct data tableremove the facts that are already in the indicator from your data table and re-upload the data tablechange the type of data table update you want to make',
      ],
    ]);
  });

  it('says that the public cannot see a fact from before the start date', () => {
    renderProblems([
      { code: 'hidden_existing_rows', items: ['E92000001, 1999, Persons, All ages'], count: 1 },
    ]);

    expect(rows()[0]?.[1]).toBe(
      'You chose only ‘Add new data’, but 1 fact in your data table already exists in the indicator:E92000001, 1999, Persons, All agesThe public cannot see these data values, because they are from before the date the indicator shows data from.',
    );
  });

  it('describes the facts that an update cannot revise', () => {
    renderProblems([
      { code: 'new_rows', items: ['E92000001, 2026, Persons, All ages'], count: 94 },
    ]);

    expect(rows()[0]?.[1]).toBe(
      'You did not choose ‘Add new data’, but 94 facts in your data table do not exist in the indicator, including:E92000001, 2026, Persons, All ages',
    );
  });

  it('offers the upload page again', () => {
    renderProblems([{ code: 'no_rows', items: [], count: 1 }]);

    const again = screen.getByRole('button', { name: 'Upload different or corrected data table' });
    expect(again.getAttribute('href')).toBe(`/publish/indicators/${ID}/data-table`);
  });

  it.each([
    'unreadable',
    'missing_column',
    'unrecognised_columns',
    'repeated_columns',
    'unpaired_category',
    'no_rows',
    'wrong_cell_count',
    'missing_cells',
    'unmatched_area_codes',
    'invalid_periods',
    'unmatched_sexes',
    'unmatched_ages',
    'unmatched_categories',
    'unmatched_value_notes',
    'ambiguous_names',
    'invalid_numbers',
    'duplicate_rows',
    'unrecognised_change_types',
    'existing_rows',
    'hidden_existing_rows',
    'new_rows',
    'added_cumulative_quarters',
    'missing_change_types',
    'change_types_not_chosen',
    'unmatched_change_types',
  ] as const)('describes %s with a problem, a detail and actions', (code) => {
    renderProblems([{ code, items: ['5'], count: 1 }]);

    const [problem, detail, actions] = rows()[0] ?? [];
    expect(problem).not.toBe('');
    expect(detail).not.toBe('');
    expect(actions).toMatch(/^You should either:check you uploaded the correct data table/);
  });
});

const CHECK = `/publish/indicators/${ID}/data-table/check`;

function renderCheck(
  props: Partial<Parameters<typeof CheckDataTablePage>[0]> = {},
  address = CHECK,
) {
  const Routes = createRoutesStub([
    {
      path: CHECK,
      Component: () => (
        <CheckDataTablePage
          dataTable={DATA_TABLE}
          filtersLimited={false}
          id={ID}
          totalPages={5237}
          {...props}
        />
      ),
    },
  ]);
  return render(<Routes initialEntries={[address]} />);
}

describe('CheckDataTablePage', () => {
  it('introduces the table with what the upload contains', () => {
    renderCheck();

    expect(document.title).toBe(`Check the indicator data table - ${serviceName} - GOV.UK`);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Check the indicator data table' }),
    ).toBeTruthy();
    expect(screen.getByText('Your upload contains 52,365 rows')).toBeTruthy();
  });

  it("summarises an update's replacement as the number of data values replaced", () => {
    renderCheck({ dataTable: { ...DATA_TABLE, replacesPublished: true } });

    const summary = document.querySelector('dl.govuk-summary-list');
    expect(summary?.querySelector('dt')?.textContent).toBe('Number of data values replaced');
    expect(summary?.querySelector('dd')?.textContent).toBe('52,365');
  });

  it('says when nothing in the upload is different, with no summary', () => {
    renderCheck({
      dataTable: {
        ...DATA_TABLE,
        rowCount: 0,
        matchingRowCount: 0,
        rows: [],
        changes: { ...CHANGES, added: 0, revised: 0 },
      },
      totalPages: 1,
    });

    expect(
      screen.getByText(
        'Nothing in your data table is different from the data already in the indicator.',
      ),
    ).toBeTruthy();
    expect(document.querySelector('.govuk-summary-list')).toBeNull();
    // An empty upload has no rows to page through or filter, but can still be continued past.
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/^Showing/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('says how many changed rows the public will not see, and goes back to the kinds chosen for another file', () => {
    renderCheck({
      dataTable: { ...DATA_TABLE, replacesPublished: true, changes: { ...CHANGES, hidden: 2 } },
    });

    expect(screen.getByText(/^2 new or changed data values are from before the date/)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Choose a different data table' }).getAttribute('href'),
    ).toBe(`/publish/indicators/${ID}/data-table/update?updateKinds=add.revise`);
  });

  it("shows the live indicator's data when a reviewer asked for revisions to it, with a way to update it", () => {
    renderCheck({ dataTable: { ...DATA_TABLE, isPublishedData: true, isFlagged: true } });

    expect(screen.getByText('The live indicator contains 52,365 rows')).toBeTruthy();
    expect(document.querySelector('.govuk-summary-list')).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Choose a different data table' }).getAttribute('href'),
    ).toBe(`/publish/indicators/${ID}/data-table/update`);
  });

  it('has no summary of changes for a new indicator', () => {
    renderCheck();

    expect(document.querySelector('.govuk-summary-list')).toBeNull();
  });

  it('tells apart rows that differ only by category type, in a column of its own', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const decile = { ...ROW, sex: null, category: 'Most deprived decile' };
    renderCheck({
      dataTable: {
        ...DATA_TABLE,
        columns: ['area_code', 'period_start', 'period_end', 'value', 'category_type', 'category'],
        rows: [
          { ...decile, dimensionKey: 'imd-2019-decile-1', categoryType: 'IMD 2019 deciles' },
          { ...decile, dimensionKey: 'imd-2015-decile-1', categoryType: 'IMD 2015 deciles' },
        ],
      },
    });

    const table = within(screen.getByRole('region', { name: 'Data table' })).getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Value', 'Period', 'Area code', 'Category type', 'Category']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['83.8', '2019/20', 'E92000001', 'IMD 2019 deciles', 'Most deprived decile'],
      ['83.8', '2019/20', 'E92000001', 'IMD 2015 deciles', 'Most deprived decile'],
    ]);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('shows the page of rows under the headings of the columns the file had', () => {
    renderCheck();

    const table = within(screen.getByRole('region', { name: 'Data table' })).getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual([
      'Value',
      'Lower CI 95.0 limit',
      'Upper CI 95.0 limit',
      'Period',
      'Area code',
      'Sex',
      'Age',
    ]);
    const [, row] = within(table).getAllByRole('row');
    expect(within(row as HTMLElement).queryAllByRole('rowheader')).toEqual([]);
    expect(
      within(row as HTMLElement)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['83.8', '83.7', '83.9', '2019/20', 'E92000001', 'Female', 'All ages']);
    expect(screen.getByText('Showing 1 to 10 of 52,365 rows')).toBeTruthy();
  });

  it('offers 10, 25 or 50 rows per page, with the current number chosen', () => {
    renderCheck({ dataTable: { ...DATA_TABLE, rowsPerPage: 25 } });

    const select = screen.getByLabelText('Rows per page') as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual(['10', '25', '50']);
    expect(select.value).toBe('25');
    expect(select.name).toBe('rowsPerPage');
    const form = select.closest('form');
    expect(form?.getAttribute('method')).toBe('get');
    expect(within(form as HTMLElement).getByRole('button', { name: 'Apply' })).toBeTruthy();
  });

  it('links to the pages around the current one, keeping the rows per page', () => {
    renderCheck({ dataTable: { ...DATA_TABLE, page: 3, rowsPerPage: 25 }, totalPages: 2095 });

    const pages = within(screen.getByRole('navigation', { name: 'Data table pages' }));
    expect(pages.getByRole('link', { name: '3' }).getAttribute('aria-current')).toBe('page');
    expect(pages.getByRole('link', { name: '2095' }).getAttribute('href')).toBe(
      `${CHECK}?page=2095&rowsPerPage=25`,
    );
    expect(pages.getByRole('link', { name: '1' }).getAttribute('href')).toBe(
      `${CHECK}?rowsPerPage=25`,
    );
    expect(pages.getByRole('link', { name: /Next/ }).getAttribute('href')).toBe(
      `${CHECK}?page=4&rowsPerPage=25`,
    );
  });

  it('keeps the filters in the page links and the rows per page form', () => {
    const query = FILTERS.map(({ id }) => `f=${id}`).join('&');
    renderCheck(
      {
        dataTable: { ...DATA_TABLE, page: 2, filters: FILTERS, matchingRowCount: 41 },
        totalPages: 5,
      },
      `${CHECK}?page=2&${query}`,
    );

    const pages = within(screen.getByRole('navigation', { name: 'Data table pages' }));
    expect(pages.getByRole('link', { name: '1' }).getAttribute('href')).toBe(`${CHECK}?${query}`);
    expect(pages.getByRole('link', { name: '5' }).getAttribute('href')).toBe(
      `${CHECK}?page=5&${query}`,
    );
    const form = screen.getByLabelText('Rows per page').closest('form') as HTMLFormElement;
    expect(new FormData(form).getAll('f')).toEqual(FILTERS.map(({ id }) => id));
    expect(screen.getByText('Showing 11 to 20 of 41 rows')).toBeTruthy();
    expect(screen.getByText('Your upload contains 52,365 rows')).toBeTruthy();
  });

  it('shows the headings and no rows when nothing matches the filters', () => {
    renderCheck({
      dataTable: { ...DATA_TABLE, filters: FILTERS, matchingRowCount: 0, rows: [] },
      totalPages: 1,
    });

    expect(screen.getByText('No rows match these filters').getAttribute('role')).toBe('status');
    const table = within(screen.getByRole('region', { name: 'Data table' })).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(1);
  });

  it('leaves out the page links when the rows fit on one page', () => {
    renderCheck({ dataTable: { ...DATA_TABLE, rowCount: 1, matchingRowCount: 1 }, totalPages: 1 });

    expect(screen.queryByRole('navigation', { name: 'Data table pages' })).toBeNull();
  });

  it('confirms the batch shown with Continue, or offers a different table', () => {
    renderCheck();

    expect(screen.getByText('By continuing, you confirm the data table is correct.')).toBeTruthy();
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    const form = continueButton.closest('form') as HTMLFormElement;
    expect(form.getAttribute('method')).toBe('post');
    expect(form.getAttribute('action')).toBe(CHECK);
    expect(new FormData(form).get('batchId')).toBe(BATCH);
    expect(
      screen.getByRole('button', { name: 'Choose a different data table' }).getAttribute('href'),
    ).toBe(`/publish/indicators/${ID}/data-table`);
  });

  it('holds the page links and Apply while the next table loads, and frees them once it has', async () => {
    const { promise: loaded, resolve: load } = Promise.withResolvers<null>();
    const Routes = createRoutesStub([
      {
        path: CHECK,
        loader: ({ request }) => (new URL(request.url).search === '' ? null : loaded),
        Component: () => (
          <>
            <CheckDataTablePage
              dataTable={{ ...DATA_TABLE, page: 2 }}
              filtersLimited={false}
              id={ID}
              totalPages={5}
            />
            <Link to={`${CHECK}?f=${FILTERS[0]?.id}`}>Filter</Link>
          </>
        ),
      },
    ]);
    render(<Routes initialEntries={[CHECK]} />);
    const pages = within(await screen.findByRole('navigation', { name: 'Data table pages' }));
    const held = () => [
      ...pages.getAllByRole('link'),
      screen.getByRole('button', { name: 'Apply' }),
    ];
    expect(held().map((control) => control.getAttribute('aria-disabled'))).toEqual(
      Array(7).fill(null),
    );

    fireEvent.click(screen.getByRole('link', { name: 'Filter' }));

    await waitFor(() =>
      expect(held().map((control) => control.getAttribute('aria-disabled'))).toEqual(
        Array(7).fill('true'),
      ),
    );
    expect(fireEvent.click(pages.getByRole('link', { name: /Next/ }))).toBe(false);
    expect(fireEvent.click(screen.getByRole('button', { name: 'Apply' }))).toBe(false);
    expect(pages.getByRole('link', { name: /Next/ }).getAttribute('href')).toBe(`${CHECK}?page=3`);

    load(null);

    await waitFor(() =>
      expect(held().map((control) => control.getAttribute('aria-disabled'))).toEqual(
        Array(7).fill(null),
      ),
    );
  });

  it('says why when the table was replaced before Continue', () => {
    renderCheck({ formError: DATA_TABLE_CHANGED });

    expect(document.title).toBe(`Error: Check the indicator data table - ${serviceName} - GOV.UK`);
    expect(within(screen.getByRole('alert')).getByText(DATA_TABLE_CHANGED)).toBeTruthy();
  });
});

describe('pageLinks', () => {
  it('fills only the first, last and neighbouring pages, leaving holes for the rest', () => {
    const links = pageLinks(99_000, 500, (page) => page);

    expect(links).toHaveLength(99_000);
    expect(Object.values(links)).toEqual([1, 499, 500, 501, 99_000]);
  });

  it('fills no page twice at either end', () => {
    expect(Object.values(pageLinks(3, 1, (page) => page))).toEqual([1, 2, 3]);
    expect(Object.values(pageLinks(3, 3, (page) => page))).toEqual([1, 2, 3]);
  });

  it('is rendered by Pagination as those pages, with ellipses for the holes', () => {
    renderCheck({ dataTable: { ...DATA_TABLE, page: 500 }, totalPages: 5237 });

    const pages = screen.getByRole('navigation', { name: 'Data table pages' });
    expect(
      within(pages)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Previous page', '1', '499', '500', '501', '5237', 'Next page']);
    expect(pages.querySelectorAll('.govuk-pagination__item--ellipsis')).toHaveLength(2);
  });
});
