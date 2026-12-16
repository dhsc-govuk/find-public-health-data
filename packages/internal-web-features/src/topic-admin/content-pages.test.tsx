// @vitest-environment jsdom

import { serviceName } from '@fphd/ui';
import { renderMarkdown } from '@fphd/ui/markdown';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { SHOWN_VERSION } from '../testing.ts';
import { TOPIC_CONTENT_CHANGED } from './content-loader.ts';
import { EditPageContentPage, PageContentTab } from './content-pages.tsx';
import { editPageContentPath, pageContentTabPath } from './paths.ts';

afterEach(cleanup);

const TOPIC_ID = '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b';

// The pages' links read router state, so they render inside a router.
function renderInRouter(page: ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe('PageContentTab', () => {
  const rows = [
    { field: 'overview-summary', label: 'Overview summary', html: null },
    {
      field: 'reports',
      label: 'Reports',
      html: renderMarkdown('- [A report](https://www.gov.uk/a-report)'),
    },
  ] as const;

  it('heads its columns as the prototype does, with each field heading its row', () => {
    renderInRouter(<PageContentTab rows={rows} topicId={TOPIC_ID} />);

    for (const heading of ['Field', 'Content', 'Edit']) {
      expect(screen.getByRole('columnheader', { name: heading })).toBeTruthy();
    }
    expect(screen.getAllByRole('rowheader').map(({ textContent }) => textContent)).toEqual([
      'Overview summary',
      'Reports',
    ]);
  });

  it("shows a field's markdown as the page will, and says when a field has none", () => {
    renderInRouter(<PageContentTab rows={rows} topicId={TOPIC_ID} />);

    const [summary, reports] = screen.getAllByRole('row').slice(1);
    if (summary === undefined || reports === undefined) throw new Error('Rows missing');
    expect(within(summary).getByText('No content added')).toBeTruthy();
    expect(within(reports).getByRole('link', { name: 'A report' }).getAttribute('href')).toBe(
      'https://www.gov.uk/a-report',
    );
  });

  it('links each field to its edit page, naming the field for a screen reader', () => {
    renderInRouter(<PageContentTab rows={rows} topicId={TOPIC_ID} />);

    expect(screen.getByRole('link', { name: 'Edit Reports' }).getAttribute('href')).toBe(
      editPageContentPath(TOPIC_ID, 'reports'),
    );
    expect(screen.getByRole('link', { name: 'Edit Overview summary' }).getAttribute('href')).toBe(
      '/manage/topics/019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b/page-content/overview-summary',
    );
  });
});

describe('EditPageContentPage', () => {
  const data = {
    topic: { id: TOPIC_ID, title: 'Smoking' },
    field: 'reports',
    label: 'Reports',
    text: '- [A report](https://www.gov.uk/a-report)',
    version: SHOWN_VERSION,
  } as const;

  it('heads the page with the field, which labels its text, filled with the stored markdown', () => {
    renderInRouter(<EditPageContentPage {...data} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeTruthy();
    expect((screen.getByLabelText('Reports') as HTMLTextAreaElement).value).toBe(data.text);
    expect(document.title).toBe(`Reports - ${serviceName} - GOV.UK`);
  });

  it('saves, or cancels back to the Page content tab', () => {
    renderInRouter(<EditPageContentPage {...data} />);

    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe(
      pageContentTabPath(TOPIC_ID),
    );
  });

  it('sends back the version of the field it was shown', () => {
    const { container } = renderInRouter(<EditPageContentPage {...data} />);

    expect(container.querySelector<HTMLInputElement>('input[name="version"]')?.value).toBe(
      SHOWN_VERSION,
    );
  });

  it('shows a rejected save with its error, what was typed and the version it answered with', () => {
    const { container } = renderInRouter(
      <EditPageContentPage
        {...data}
        content="Too long"
        fieldErrors={{ content: 'Reports must be 10,000 characters or fewer' }}
        savedVersion="a-later-version"
      />,
    );

    expect(
      within(screen.getByRole('alert')).getByRole('link', {
        name: 'Reports must be 10,000 characters or fewer',
      }),
    ).toBeTruthy();
    expect((screen.getByLabelText(/Reports/) as HTMLTextAreaElement).value).toBe('Too long');
    expect(container.querySelector<HTMLInputElement>('input[name="version"]')?.value).toBe(
      'a-later-version',
    );
    expect(document.title).toBe(`Error: Reports - ${serviceName} - GOV.UK`);
  });

  it('says when someone else changed the field since the page was shown', () => {
    renderInRouter(<EditPageContentPage {...data} formError={TOPIC_CONTENT_CHANGED} />);

    expect(within(screen.getByRole('alert')).getByText(TOPIC_CONTENT_CHANGED)).toBeTruthy();
    expect(document.title).toBe(`Error: Reports - ${serviceName} - GOV.UK`);
  });
});
