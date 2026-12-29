// @vitest-environment jsdom

import {
  DATA_TABLE_COLUMNS,
  DATA_TABLE_PROBLEM_CODES,
  REQUIRED_COLUMNS,
} from '@fphd/internal-api-features/contract';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { DATA_TABLE_TOO_SLOW } from '../indicator-data-table/loader.ts';
import { dataTableProblemTitle } from '../indicator-data-table/problem-content.tsx';
import { PublisherGuidancePage } from './page.tsx';
import { GUIDANCE_ANCHORS } from './paths.ts';

afterEach(cleanup);

function renderPage(feedbackMailbox?: string) {
  return render(
    <MemoryRouter initialEntries={['/publish/guidance']}>
      <PublisherGuidancePage feedbackMailbox={feedbackMailbox} />
    </MemoryRouter>,
  );
}

function contents() {
  return within(screen.getByRole('navigation', { name: 'Contents' }));
}

function tableUnder(heading: string) {
  return within(screen.getByRole('table', { name: heading }));
}

describe('PublisherGuidancePage', () => {
  it('heads the page "Publisher guidance"', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Publisher guidance' })).toBeTruthy();
  });

  it('holds every anchor a guidance link can point at, once each', () => {
    const { container } = renderPage();

    for (const anchor of GUIDANCE_ANCHORS) {
      expect(container.querySelectorAll(`[id="${anchor}"]`), anchor).toHaveLength(1);
    }
  });

  it('lists each section and its parts in the contents, each linking to its heading', () => {
    const { container } = renderPage();
    const links = contents().getAllByRole('link');

    expect(links.map((link) => link.textContent)).toEqual([
      'Indicator data table format',
      'File format',
      'Columns',
      'Rules for values',
      'Example file',
      'Reference data',
      'If your data table does not upload',
      'Known limits in private beta',
      'Contact',
      'Writing accessible content',
      'Sentence and paragraph length',
      'Technical terms and acronyms',
      'Plain language alternatives',
      'Vocabulary and punctuation',
      'Formatting text with markdown',
      'Equations and mathematical notation',
      'Data attributes',
      'Value types, counts and units',
      'Sex, gender and ethnicity',
      'Ages',
      'Time periods',
      'Polarity',
      'Metadata',
      'Mandatory',
      'Standardised fields',
      'Dependent on indicator',
      'Tagging',
      'GOV.UK research and statistics link',
      'Publishing',
      'Update frequency',
      'Publishing date',
      'Notes for IMRG review (not visible to consumers)',
      'Team QA check',
      'Review process for new indicators',
      'Updating indicators',
    ]);
    for (const link of links) {
      const { hash, pathname } = new URL(link.getAttribute('href') ?? '', 'http://localhost');
      const target = container.querySelector(`[id="${hash.slice(1)}"]`);
      expect(pathname).toBe('/publish/guidance');
      expect(target?.matches('h2, h3'), link.textContent ?? '').toBe(true);
      expect(target?.textContent).toBe(link.textContent);
    }
  });

  it('lists every column a data table may have, saying which are required', () => {
    renderPage();
    const table = tableUnder('Columns');
    const headers = table.getAllByRole('rowheader').map((header) => header.textContent);

    expect(headers).toEqual([...DATA_TABLE_COLUMNS]);
    for (const column of REQUIRED_COLUMNS) {
      const row = table.getByRole('rowheader', { name: column }).closest('tr');
      expect(row?.children[1]?.textContent, column).toMatch(/^Yes/);
    }
  });

  it('lists every problem a refused data table can show, as the problems page heads it', () => {
    renderPage();
    const headers = tableUnder('If your data table does not upload')
      .getAllByRole('rowheader')
      .map((header) => header.textContent);

    expect(headers).toEqual([
      ...DATA_TABLE_PROBLEM_CODES.map((code) => dataTableProblemTitle(code)),
      DATA_TABLE_TOO_SLOW,
    ]);
    expect(headers).toContain('[column] column missing');
  });

  it('links to a download of each reference data list', () => {
    renderPage();
    const table = tableUnder('Reference data');

    expect(
      table.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['sexes.csv', '/publish/guidance/reference-data/sexes'],
      ['ages.csv', '/publish/guidance/reference-data/ages'],
      ['categories.csv', '/publish/guidance/reference-data/categories'],
      ['value-notes.csv', '/publish/guidance/reference-data/value-notes'],
      ['areas.csv', '/publish/guidance/reference-data/areas'],
    ]);
    expect(table.getByRole('rowheader', { name: 'Sexes' }).closest('tr')?.textContent).toContain(
      'sex, notes',
    );
  });

  it('gives the service team mailbox for questions, when there is one', () => {
    renderPage('team@example.com');

    expect(screen.getByRole('link', { name: 'team@example.com' }).getAttribute('href')).toBe(
      'mailto:team@example.com',
    );
  });

  it('asks questions of the service team without an address, when there is no mailbox', () => {
    const { container } = renderPage();
    const contact = container.querySelector('#data-table-contact')?.nextElementSibling;

    expect(contact?.textContent).toBe(
      'For questions about formatting and uploading data tables, contact the service team.',
    );
  });

  it('gives each question its guidance and examples, headed by the question', () => {
    renderPage();
    const name = screen.getByRole('rowheader', { name: 'Name' });
    const row = within(name.closest('tr') as HTMLElement);

    expect(name.id).toBe('name');
    expect(row.getByText('A good indicator name is:')).toBeTruthy();
    expect(row.getByText('Percentage of GP patients aged 17 and over with diabetes')).toBeTruthy();
  });

  it('gives the standard calculation method of each value type, or says there is none', () => {
    renderPage();
    const table = tableUnder('Indicator calculation methods');

    expect(table.getByRole('rowheader', { name: 'Count' }).closest('tr')?.textContent).toBe(
      'CountValue and count are the same.',
    );
    expect(table.getByRole('rowheader', { name: 'Score' }).closest('tr')?.textContent).toBe(
      'ScoreNo standard method available',
    );
  });

  it('opens the confidence interval methods with what a confidence interval is', () => {
    renderPage();
    const [, general] = tableUnder('Confidence interval methods').getAllByRole('row');

    expect(general?.textContent).toMatch(/^\[General\]A confidence interval is a range of values/);
  });

  it.each([
    ['new indicator', 'a new indicator', 'indicator-workflow-new.svg', 'new-indicator'],
    ['update', 'an update', 'indicator-workflow-update.svg', 'update'],
  ])(
    'shows the %s workflow diagram and links to it at full size',
    (linked, described, file, slug) => {
      renderPage();
      const src = screen
        .getByRole('img', {
          name: `Diagram of each status ${described} moves through and who moves it on.`,
        })
        .getAttribute('src');

      expect(src?.endsWith(`/${file}`)).toBe(true);
      expect(
        screen
          .getByRole('link', { name: `Open the ${linked} diagram at full size` })
          .getAttribute('href'),
      ).toBe(`/publish/guidance/workflow-diagram/${slug}`);
    },
  );

  it('links to no technical guidance, which the public site does not have yet', () => {
    renderPage();

    expect(screen.queryByText(/Read our technical guidance/)).toBeNull();
  });
});
