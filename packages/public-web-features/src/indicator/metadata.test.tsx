// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import type { IndicatorDetail, IndicatorPageDetail } from './loader.ts';
import { BackgroundInformation, IndicatorDefinition, IndicatorSummary } from './metadata.tsx';

afterEach(cleanup);

const indicator: IndicatorDetail = {
  goal: null,
  shortId: 108,
  slug: 'an-indicator',
  name: 'An indicator',
  valueType: 'Proportion',
  valueMeasure: null,
  unit: '%',
  yearType: { value: 'calendar', label: 'Calendar' },
  timePeriods: 'Calendar years (1 January to 31 December)',
  rollingFrequency: null,
  valuesCumulative: false,
  updateFrequency: 'annually',
  updateFrequencyReason: null,
  updateFrequencyText: null,
  updateFrequencyYears: null,
  polarity: 'lower-is-better',
  ciMethod: null,
  ciConfidenceLevel: null,
  comparatorMethod: null,
  officialStatisticsDesignation: null,
  dataUpdatedAt: null,
  firstPublishedAt: '2026-04-20T00:00:00.000Z',
  lastPublishedAt: '2026-04-20T00:00:00.000Z',
  definition: null,
  rationale: null,
  methodology: null,
  numeratorDefinition: 'Deaths',
  denominatorDefinition: null,
  numeratorDisclosureControl: null,
  denominatorDisclosureControl: null,
  caveats: null,
  notes: null,
  dataSource: null,
  numeratorSources: [
    { provider: 'Office for National Statistics (ONS)', source: 'Annual mortality extract' },
    { provider: 'NHS England (NHSE)', source: null },
  ],
  denominatorSources: [],
  dataValues: [],
  areaTypes: [],
  topics: [],
  classifications: [],
  updateSummaries: [],
  researchLinks: [],
  publishedGroupings: [],
};

function renderBackground(detail: IndicatorPageDetail) {
  render(
    <MemoryRouter>
      <BackgroundInformation indicator={detail} />
    </MemoryRouter>,
  );
}

function attributeNames() {
  return screen.getAllByRole('term').map((term) => term.textContent);
}

it('links each subtopic to the filtered topic data page', () => {
  render(
    <MemoryRouter>
      <IndicatorSummary
        observations={[]}
        indicator={{
          ...indicator,
          topics: [
            {
              slug: 'diabetes',
              title: 'Diabetes',
              subtopics: [{ slug: 'prevalence-and-risk', title: 'Prevalence and risk' }],
            },
          ],
        }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText('Subtopic')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Prevalence and risk' }).getAttribute('href')).toBe(
    '/topics/diabetes?tab-topic=data&subtopic=prevalence-and-risk',
  );
});

describe('IndicatorSummary', () => {
  function renderSummary(detail: IndicatorPageDetail) {
    render(
      <MemoryRouter>
        <IndicatorSummary indicator={detail} observations={[]} />
      </MemoryRouter>,
    );
  }

  function summaryRow(name: string) {
    const term = screen.getAllByRole('term').find((entry) => entry.textContent === name);

    return term?.nextElementSibling?.textContent;
  }

  it('reads Trend unavailable for an indicator with no England figure', () => {
    render(
      <MemoryRouter>
        <IndicatorSummary indicator={indicator} observations={[]} trendObservations={null} />
      </MemoryRouter>,
    );

    expect(summaryRow('Trend (last 5 periods)')).toBe('Trend unavailable (no England figure)');
  });

  it('reads Updated once a later version has been published', () => {
    renderSummary({ ...indicator, lastPublishedAt: '2026-09-01T09:00:00.000Z' });

    expect(summaryRow('Status')).toBe('Updated');
  });

  it('gives no status to an indicator published once, though its data has a date', () => {
    renderSummary({ ...indicator, dataUpdatedAt: '2026-04-20T00:00:00.000Z' });

    expect(summaryRow('Status')).toBeUndefined();
    expect(summaryRow('Last updated')).toBe('20 April 2026');
  });

  it('gives the update frequency as its label when it has no reason', () => {
    renderSummary(indicator);

    expect(summaryRow('Update frequency')).toBe('Annually');
  });

  it('leaves out the update frequency of an indicator imported without one', () => {
    renderSummary({ ...indicator, updateFrequency: null });

    expect(summaryRow('Update frequency')).toBeUndefined();
  });

  it.each([
    ['no-fixed-frequency', 'No fixed frequency, for the following reason:'],
    ['no-longer-updated', 'This indicator will no longer be updated for the following reason:'],
  ] as const)('introduces the reason for %s and shows it below', (updateFrequency, text) => {
    renderSummary({
      ...indicator,
      updateFrequency,
      updateFrequencyReason: 'The survey ended in 2024.\nNo replacement is planned.',
    });

    expect(summaryRow('Update frequency')).toBe(
      `${text}The survey ended in 2024.\nNo replacement is planned.`,
    );
    expect(screen.getByText(/^The survey ended in 2024\./).className).toContain(
      'fphd-metadata-text',
    );
  });

  it('gives the label alone for an indicator imported with no fixed frequency and no reason', () => {
    renderSummary({ ...indicator, updateFrequency: 'no-fixed-frequency' });

    expect(summaryRow('Update frequency')).toBe('No fixed frequency');
  });

  it('leaves the definition out of the summary', () => {
    renderSummary({ ...indicator, definition: 'Deaths under 75 per 100,000 people.' });

    expect(summaryRow('Definition')).toBeUndefined();
    expect(screen.queryByText('Deaths under 75 per 100,000 people.')).toBeNull();
  });
});

it('names the official statistics designation in the summary', () => {
  render(
    <MemoryRouter>
      <IndicatorSummary
        observations={[]}
        indicator={{
          ...indicator,
          officialStatisticsDesignation: 'accredited-official-statistics',
        }}
      />
    </MemoryRouter>,
  );

  expect(screen.getByText('Designation')).toBeTruthy();
  expect(screen.getByText('Accredited official statistics')).toBeTruthy();
});

describe('IndicatorDefinition', () => {
  it('shows the definition in a two-thirds column, keeping its line breaks', () => {
    render(<IndicatorDefinition text={'Deaths under 75.\n\nPer 100,000 people.'} />);

    const definition = screen.getByText(/^Deaths under 75\./);
    expect(definition.tagName).toBe('P');
    expect(definition.className).toContain('fphd-metadata-text');
    expect(definition.parentElement?.className).toBe('govuk-grid-column-two-thirds');
  });

  it('shows nothing for an indicator with no definition', () => {
    const { container } = render(<IndicatorDefinition text={null} />);

    expect(container.innerHTML).toBe('');
  });
});

describe('BackgroundInformation', () => {
  it('lists each numerator source, naming a provider alone where it has no specific source', () => {
    renderBackground(indicator);

    const sources = within(screen.getByRole('list')).getAllByRole('listitem');

    expect(sources.map((item) => item.textContent)).toEqual([
      'Office for National Statistics (ONS): Annual mortality extract',
      'NHS England (NHSE)',
    ]);
  });

  it('leaves out a part with neither sources nor a definition', () => {
    renderBackground(indicator);

    expect(screen.getByRole('heading', { name: 'Numerator' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Denominator' })).toBeNull();
  });

  it("shows each figure's disclosure control under it, and none under Other notes and caveats", () => {
    renderBackground({
      ...indicator,
      numeratorDisclosureControl: 'Counts under 5 are suppressed',
      notes: 'A note',
    });

    const numerator = screen.getByRole('heading', { name: 'Numerator' }).nextElementSibling
      ?.nextElementSibling as HTMLElement;
    expect(within(numerator).getByText('Disclosure control')).toBeDefined();
    expect(within(numerator).getByText('Counts under 5 are suppressed')).toBeDefined();
    expect(screen.getAllByText('Disclosure control')).toHaveLength(1);
  });

  it('lists the caveats before the notes under Other notes and caveats', () => {
    renderBackground({ ...indicator, caveats: 'Survey data.', notes: 'Revised in 2024.' });

    const list = screen.getByRole('heading', { name: 'Other notes and caveats' })
      .nextElementSibling as HTMLElement;
    expect(
      Array.from(list.querySelectorAll('.govuk-summary-list__key')).map((key) => key.textContent),
    ).toEqual(['Caveats', 'Notes']);
  });

  it('shows a lone data value under its own heading with its sources, definition and disclosure control', () => {
    renderBackground({
      ...indicator,
      numeratorSources: [],
      numeratorDefinition: null,
      dataValues: [
        {
          sources: [{ provider: 'NHS England (NHSE)', source: null }],
          definition: 'Hospital admissions',
          disclosureControl: 'Rounded to the nearest 5',
        },
      ],
    });

    expect(screen.queryByRole('heading', { name: 'Numerator' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Data value' })).toBeDefined();
    expect(screen.getByText('Data value sources')).toBeDefined();
    expect(screen.getByText('Hospital admissions')).toBeDefined();
    expect(screen.getByText('Rounded to the nearest 5')).toBeDefined();
  });

  it('numbers the data values when there are several', () => {
    const dataValue = { sources: [], definition: 'Admissions', disclosureControl: null };
    renderBackground({
      ...indicator,
      numeratorSources: [],
      numeratorDefinition: null,
      dataValues: [dataValue, { ...dataValue, definition: 'Population' }],
    });

    expect(screen.getByRole('heading', { name: 'Data value 1' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Data value 2' })).toBeDefined();
  });

  it('lists the value type and unit among the data attributes', () => {
    renderBackground(indicator);

    expect(attributeNames()).toEqual(expect.arrayContaining(['Value type', 'Unit']));
    expect(screen.getByText('%')).toBeTruthy();
  });

  it('lists no frequency for an indicator imported without one', () => {
    renderBackground({ ...indicator, updateFrequency: null });

    expect(attributeNames()).not.toContain('Frequency');
    expect(attributeNames()).toContain('Polarity');
  });

  it('lists no unit for values that have none', () => {
    renderBackground({ ...indicator, unit: null });

    expect(attributeNames()).toContain('Value type');
    expect(attributeNames()).not.toContain('Unit');
  });

  it('lists the time periods in place of the year type', () => {
    renderBackground(indicator);

    expect(attributeNames()).toContain('Time periods');
    expect(attributeNames()).not.toContain('Year type');
    expect(screen.getByText('Calendar years (1 January to 31 December)')).toBeTruthy();
  });

  it('lists time periods that roll with their frequency, and no cumulative values', () => {
    renderBackground({ ...indicator, rollingFrequency: 'quarters', valuesCumulative: true });

    const rolling = screen
      .getAllByRole('term')
      .find((term) => term.textContent === 'Rolling time periods');
    expect(rolling?.nextElementSibling?.textContent).toBe('Quarters');
    expect(attributeNames()).not.toContain('Cumulative values');
  });

  it('lists no rolling row for time periods that do not roll', () => {
    renderBackground(indicator);

    expect(attributeNames()).not.toContain('Rolling time periods');
  });

  it('lists the frequency with the reason the publisher gave', () => {
    renderBackground({
      ...indicator,
      updateFrequency: 'no-fixed-frequency',
      updateFrequencyReason: 'Published when the survey runs.',
    });

    const frequency = screen
      .getAllByRole('term')
      .find((term) => term.textContent === 'Frequency')?.nextElementSibling;

    expect(frequency?.textContent).toBe(
      'No fixed frequency, for the following reason:Published when the survey runs.',
    );
  });

  it('lists no year type for an indicator of months, which has none', () => {
    renderBackground({ ...indicator, yearType: null });

    expect(attributeNames()).toContain('Value type');
    expect(attributeNames()).not.toContain('Year type');
  });

  /** The rows of the summary list after a heading, each as its term and description. */
  function rowsAfter(heading: string) {
    const list = screen.getByRole('heading', { name: heading }).nextElementSibling;
    expect(list).not.toBeNull();
    return within(list as HTMLElement)
      .getAllByRole('term')
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
  }

  const researchLinks = [
    {
      url: 'https://www.gov.uk/government/statistics/profile-update-january-2027',
      linkText: 'Profile update: January 2027',
      publishedAt: '2027-01-20T09:30:00.000Z',
    },
    {
      url: 'https://www.gov.uk/government/statistics/profile-update-october-2026',
      linkText: 'Profile update: October 2026',
      publishedAt: '2026-10-09T09:30:00.000Z',
    },
    {
      url: 'https://www.gov.uk/government/statistics/profile-update-july-2026',
      linkText: 'Profile update: July 2026',
      publishedAt: '2026-07-10T09:30:00.000Z',
    },
  ];

  it('lists the update summaries under History, each beside the date its update went live', () => {
    renderBackground({
      ...indicator,
      updateSummaries: [
        { publishedAt: '2027-01-20T09:30:00.000Z', summary: 'Renamed the indicator.' },
        { publishedAt: '2026-11-02T09:30:00.000Z', summary: 'Added 2025 data.\nFixed a typo.' },
      ],
    });

    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();
    expect(rowsAfter('Updates')).toEqual([
      ['20 January 2027', 'Renamed the indicator.'],
      ['2 November 2026', 'Added 2025 data.\nFixed a typo.'],
    ]);
  });

  it('has no History for an indicator with no update summaries and one research link', () => {
    renderBackground({ ...indicator, researchLinks: researchLinks.slice(0, 1) });

    expect(screen.queryByRole('heading', { name: 'History' })).toBeNull();
  });

  it('links the latest research and statistics release in the Overview, after the rationale', () => {
    renderBackground({ ...indicator, rationale: 'Why it matters.', researchLinks });

    const overview = screen.getByRole('heading', { name: 'Overview' }).nextElementSibling;
    const terms = within(overview as HTMLElement)
      .getAllByRole('term')
      .map((term) => term.textContent);
    expect(terms.slice(-2)).toEqual(['Rationale', 'Latest GOV.UK research and statistics release']);
    expect(
      within(overview as HTMLElement)
        .getByRole('link', { name: 'Profile update: January 2027' })
        .getAttribute('href'),
    ).toBe(researchLinks[0]?.url);
  });

  it('has no research and statistics release row for an indicator with no links', () => {
    renderBackground(indicator);

    expect(screen.queryByText('Latest GOV.UK research and statistics release')).toBeNull();
  });

  it('lists the earlier releases under History, each beside the date the version adding it went live', () => {
    renderBackground({ ...indicator, researchLinks });

    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Updates' })).toBeNull();
    expect(rowsAfter('Previous GOV.UK research and statistics releases')).toEqual([
      ['9 October 2026', 'Profile update: October 2026'],
      ['10 July 2026', 'Profile update: July 2026'],
    ]);
    expect(
      screen.getByRole('link', { name: 'Profile update: July 2026' }).getAttribute('href'),
    ).toBe(researchLinks[2]?.url);
  });
});

describe.each(['summary', 'background'] as const)('%s update frequency', (surface) => {
  const updateFrequencyText = 'Annual measurements during the academic year.\nPublished in winter.';

  function frequencyRow(detail: IndicatorDetail) {
    render(
      <MemoryRouter>
        {surface === 'summary' ? (
          <IndicatorSummary indicator={detail} observations={[]} />
        ) : (
          <BackgroundInformation indicator={detail} />
        )}
      </MemoryRouter>,
    );
    const name = surface === 'summary' ? 'Update frequency' : 'Frequency';

    return screen.getAllByRole('term').find((term) => term.textContent === name)
      ?.nextElementSibling;
  }

  it('shows the description of an other frequency with its line breaks', () => {
    const row = frequencyRow({ ...indicator, updateFrequency: 'other', updateFrequencyText });

    expect(row?.textContent).toBe(updateFrequencyText);
    expect(row?.querySelector('.fphd-metadata-text')?.textContent).toBe(updateFrequencyText);
  });

  it('shows the number of years of a frequency of more than 1 year', () => {
    const row = frequencyRow({
      ...indicator,
      updateFrequency: 'every-n-years',
      updateFrequencyYears: 3,
    });

    expect(row?.textContent).toBe('Every 3 years');
  });

  it('shows the reason the publisher gave below its introduction', () => {
    const row = frequencyRow({
      ...indicator,
      updateFrequency: 'no-longer-updated',
      updateFrequencyReason: 'The survey has ended.',
    });

    expect(row?.textContent).toBe(
      'This indicator will no longer be updated for the following reason:The survey has ended.',
    );
    expect(
      [...(row?.querySelectorAll('.fphd-metadata-text') ?? [])].map((part) => part.textContent),
    ).toEqual(['The survey has ended.']);
  });
});

describe('placeholders', () => {
  function row(name: string) {
    const term = screen.getAllByRole('term').find((entry) => entry.textContent === name);

    return term?.nextElementSibling?.textContent;
  }

  function renderSummary(detail: IndicatorPageDetail) {
    render(
      <MemoryRouter>
        <IndicatorSummary indicator={detail} observations={[]} />
      </MemoryRouter>,
    );
  }

  const unanswered: IndicatorPageDetail = {
    ...indicator,
    valueType: null,
    unit: null,
    polarity: null,
    updateFrequency: null,
    timePeriods: null,
    rollingFrequency: null,
    valuesCumulative: null,
    unanswered: ['valueType', 'unit', 'polarity', 'updateFrequency', 'timePeriods'],
    dataState: 'ready',
  };

  it("reads [Not entered yet] for each data attribute a preview's draft hasn't answered", () => {
    renderBackground(unanswered);

    for (const name of ['Value type', 'Unit', 'Time periods', 'Frequency', 'Polarity']) {
      expect(row(name)).toBe('[Not entered yet]');
    }
  });

  it("reads [Not entered yet] for an update frequency a preview's draft hasn't answered", () => {
    renderSummary(unanswered);

    expect(row('Update frequency')).toBe('[Not entered yet]');
  });

  it('shows rolling time periods and cumulative values in a preview, each only when they are so', () => {
    renderBackground({
      ...indicator,
      rollingFrequency: 'quarters',
      valuesCumulative: true,
      unanswered: [],
    });

    expect(row('Rolling time periods')).toBe('Quarters');
    expect(row('Cumulative values')).toBe('Yes');

    cleanup();
    renderBackground({ ...indicator, unanswered: [] });

    expect(attributeNames()).not.toContain('Rolling time periods');
    expect(attributeNames()).not.toContain('Cumulative values');
  });

  it('shows answers the unanswered list does not name as the public page would', () => {
    renderBackground({ ...indicator, unit: null, unanswered: ['valueType'], dataState: 'ready' });

    expect(attributeNames()).not.toContain('Unit');
    expect(row('Value type')).toBe('[Not entered yet]');
    expect(row('Polarity')).toBe('Lower is better');
  });

  it.each([
    ['no-upload', '[Not provided yet]'],
    ['read-models-missing', "[Data isn't shown in the preview yet]"],
    ['metadata-only', '[Not shown in this preview]'],
  ] as const)('reads %s data as %s where the page needs data', (dataState, text) => {
    renderSummary({ ...indicator, dataState });

    expect(row('Period covered')).toBe(text);
    expect(row('Trend (last 5 periods)')).toBe(text);

    cleanup();
    renderBackground({ ...indicator, dataState });

    expect(row('Ages')).toBe(text);
    expect(row('Sex')).toBe(text);
  });

  it('never shows a placeholder for the public detail, even with no data', () => {
    renderSummary(indicator);

    expect(row('Period covered')).toBe('No data');
    expect(screen.queryByText(/\[Not/)).toBeNull();

    cleanup();
    renderBackground({ ...indicator, unit: null, updateFrequency: null });

    expect(screen.queryByText(/\[Not/)).toBeNull();
    expect(attributeNames()).not.toContain('Ages');
  });
});
