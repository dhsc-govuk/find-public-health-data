// @vitest-environment jsdom
import type { ResearchLinksFormValues } from '@fphd/internal-api-features/contract';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { removeIntent } from '../form/list-form.ts';
import { noRefusal } from '../testing.ts';
import { ResearchLinksPage } from './page.tsx';

afterEach(cleanup);

const TITLE = 'Do you have a GOV.UK research and statistics link to add?';

const july = {
  url: 'https://www.gov.uk/government/statistics/profile-update-july-2026',
  linkText: 'Profile update: July 2026',
  addedInVersionId: '01a0d858-9885-764e-8d53-6826aec67010',
  publishedAt: '2026-07-10T09:30:00.000Z',
};

const blank: ResearchLinksFormValues = {
  hasResearchLink: '',
  researchLinkUrl: '',
  researchLinkText: '',
  earlierResearchLinks: [],
};

// The error summary's links read router state, so the page renders inside a router.
function renderPage(values: ResearchLinksFormValues, props: Partial<typeof noRefusal> = {}) {
  return render(
    <MemoryRouter>
      <ResearchLinksPage {...noRefusal} values={values} {...props} />
    </MemoryRouter>,
  );
}

describe('ResearchLinksPage', () => {
  it('asks the question as the page heading, with Yes revealing the URL and link text', () => {
    renderPage(blank);

    expect(screen.getByRole('heading', { level: 1, name: TITLE })).toBeTruthy();
    const question = screen.getByRole('group', { name: TITLE });
    expect(within(question).getByRole('radio', { name: 'Yes' })).toBeTruthy();
    expect(within(question).getByRole('radio', { name: 'No' })).toBeTruthy();
    expect(screen.getByLabelText('Enter URL')).toBeTruthy();
    expect(screen.getByLabelText('Enter link text')).toBeTruthy();
  });

  it('has no Previous links for a draft without earlier links', () => {
    renderPage(blank);

    expect(screen.queryByRole('heading', { name: 'Previous links' })).toBeNull();
  });

  it('lists the earlier links, each with a Remove button and carried in hidden fields', () => {
    const { container } = renderPage({ ...blank, earlierResearchLinks: [july] });

    expect(screen.getByRole('heading', { level: 2, name: 'Previous links' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Profile update: July 2026' }).getAttribute('href'),
    ).toBe(july.url);
    const remove = screen.getByRole('button', { name: 'Remove Profile update: July 2026' });
    expect(remove.getAttribute('value')).toBe(removeIntent(0));
    const hidden = [...container.querySelectorAll('input[type="hidden"]')].map((input) => [
      input.getAttribute('name'),
      input.getAttribute('value'),
    ]);
    expect(hidden).toEqual(
      expect.arrayContaining([
        ['earlierResearchLinks[0].url', july.url],
        ['earlierResearchLinks[0].linkText', july.linkText],
        ['earlierResearchLinks[0].addedInVersionId', july.addedInVersionId],
        ['earlierResearchLinks[0].publishedAt', july.publishedAt],
      ]),
    );
  });

  it('dates each earlier link by when the version that added it was published', () => {
    renderPage({ ...blank, earlierResearchLinks: [july] });

    const link = screen.getByRole('link', { name: 'Profile update: July 2026' });
    expect(link.parentElement?.textContent).toBe('10 July 2026Profile update: July 2026');
  });

  it('shows an earlier link whose URL is not a web address as text, not a link', () => {
    const { container } = renderPage({
      ...blank,
      earlierResearchLinks: [{ ...july, url: 'javascript:alert(1)' }],
    });

    expect(screen.queryByRole('link', { name: 'Profile update: July 2026' })).toBeNull();
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
    expect(container.querySelector('.fphd-added-list__item > span')?.textContent).toBe(
      '10 July 2026Profile update: July 2026',
    );
  });

  it('points an error about the earlier links to the Previous links heading', () => {
    renderPage(
      { ...blank, earlierResearchLinks: [july] },
      { fieldErrors: { earlierResearchLinks: 'This answer could not be read. Try again.' } },
    );

    const summaryLink = screen.getByRole('link', {
      name: 'This answer could not be read. Try again.',
    });
    const target = summaryLink.getAttribute('href')?.slice(1) ?? '';
    expect(document.getElementById(target)?.textContent).toBe('Previous links');
  });

  it('shows a refusal beside the question', () => {
    renderPage(blank, {
      fieldErrors: {
        hasResearchLink: 'Select whether you have a GOV.UK research and statistics link to add',
      },
    });

    expect(
      screen.getAllByText('Select whether you have a GOV.UK research and statistics link to add', {
        exact: false,
      }).length,
    ).toBeGreaterThan(1);
  });
});
