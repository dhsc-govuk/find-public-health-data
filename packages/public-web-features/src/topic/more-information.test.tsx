// @vitest-environment jsdom

import { renderMarkdown } from '@fphd/ui/markdown';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TopicMoreInformation } from './more-information.tsx';
import type { TopicPageContent } from './page-content.ts';

afterEach(cleanup);

const OHID_LINK = 'Release calendar for the Office for Health Improvement and Disparities';

const NONE: TopicPageContent = {
  summary: null,
  officialStatistics: null,
  reports: null,
  regionalAndLocal: null,
  otherInformation: null,
};

const DIABETES = { title: 'Diabetes' };

function links(text: string) {
  return renderMarkdown(text);
}

it('links to the OHID release calendar on GOV.UK for a topic without page content', () => {
  render(
    <TopicMoreInformation
      content={{ ...NONE, summary: links('Only an overview summary') }}
      topic={DIABETES}
    />,
  );
  expect(
    screen.getByText(
      'Find upcoming official statistics releases about public health data on GOV.UK.',
    ),
  ).toBeTruthy();
  expect(screen.getByRole('link', { name: OHID_LINK }).getAttribute('href')).toBe(
    'https://www.gov.uk/search/research-and-statistics?content_store_document_type=upcoming_statistics&organisations[]=office-for-health-improvement-and-disparities&order=release-date-oldest',
  );
  expect(screen.queryByRole('heading')).toBeNull();
});

it('shows every filled section in order, each with its heading, introduction and content', () => {
  const { container } = render(
    <TopicMoreInformation
      content={{
        ...NONE,
        officialStatistics: links('- [Diabetes release](https://www.gov.uk/release)'),
        reports: links('- [A report](https://www.gov.uk/report)'),
        regionalAndLocal: links('- [Explorer](https://example.com/explorer) (May 2026)'),
        otherInformation: links('- [Diabetes on GOV.UK](https://www.gov.uk/diabetes)'),
      }}
      topic={DIABETES}
    />,
  );

  expect(
    screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent),
  ).toEqual([
    'Official statistical information on GOV.UK',
    'Reports',
    'Regional and local information',
    'Other information',
  ]);
  expect(
    [...container.querySelectorAll('h2 + p.govuk-body')].map(({ textContent }) => textContent),
  ).toEqual([
    'Find official statistics releases and statistical commentaries about diabetes data published on GOV.UK.',
    'Find analysis and explanation of the diabetes data.',
    'Find more information about diabetes in your area.',
  ]);
  expect(screen.getByRole('link', { name: 'Explorer' }).closest('li')?.textContent).toBe(
    'Explorer (May 2026)',
  );
  expect(screen.queryByRole('link', { name: OHID_LINK })).toBeNull();
});

it('leaves out the sections with no content', () => {
  render(
    <TopicMoreInformation content={{ ...NONE, reports: links('A report.') }} topic={DIABETES} />,
  );

  expect(
    screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent),
  ).toEqual(['Reports']);
  expect(screen.queryByRole('link', { name: OHID_LINK })).toBeNull();
});

it('introduces Other information with nothing but its content', () => {
  const { container } = render(
    <TopicMoreInformation
      content={{ ...NONE, otherInformation: links('Some other information.') }}
      topic={DIABETES}
    />,
  );

  expect([...container.querySelectorAll('p')].map(({ textContent }) => textContent)).toEqual([
    'Some other information.',
  ]);
});
