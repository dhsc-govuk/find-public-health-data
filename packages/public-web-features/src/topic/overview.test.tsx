// @vitest-environment jsdom
import { renderMarkdown } from '@fphd/ui/markdown';
import { tableSummary } from '@fphd/utils/observation-series';
import { publicYearType } from '@fphd/utils/period-type';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it, vi } from 'vitest';
import type { IndicatorObservation, SelectedIndicator } from '../indicator/loader.ts';
import { observation, selected, sex } from '../indicator/view.testing.ts';
import { EMPTY_SEARCH_STATE } from '../search/url.ts';
import { topicTableSelection } from './data.ts';
import { TopicOverview } from './overview.tsx';
import { topicOverviewModel } from './overview-model.ts';

vi.mock('./geographies.tsx', () => ({ TopicGeographies: () => null }));

type Props = ComponentProps<typeof TopicOverview>;

const TRENDS = {
  total: 1,
  better: 0,
  worse: 0,
  unchanged: 0,
  increasing: 0,
  decreasing: 0,
  unavailable: 1,
};

function card(
  observations: IndicatorObservation[],
  detail: Partial<SelectedIndicator['detail']>,
  overview: Partial<Props['overview']> = {},
  description = 'About diabetes',
) {
  const entry = selected();
  const html = renderToStaticMarkup(
    <RouterProvider
      router={createMemoryRouter([
        {
          path: '/',
          element: (
            <TopicOverview
              summary={description ? renderMarkdown(description) : null}
              topic={{ slug: 'diabetes', title: 'Diabetes', description } as Props['topic']}
              overview={{
                search: EMPTY_SEARCH_STATE as Props['overview']['search'],
                trends: TRENDS,
                area: undefined,
                unavailableArea: undefined,
                highlights: topicOverviewModel(
                  topicTableSelection(
                    [
                      {
                        ...entry,
                        detail: { ...entry.detail, ...detail },
                        ...tableSummary(
                          [{ areaCode: 'E92000001', areaName: 'England', observations }],
                          'sparkline',
                          { ...entry.detail, ...detail },
                        ),
                      },
                    ],
                    5,
                    8,
                  ),
                ),
                ...overview,
              }}
            />
          ),
        },
      ])}
    />,
  );
  return new DOMParser().parseFromString(html, 'text/html');
}

function summary(doc: Document) {
  return [...doc.querySelectorAll('.govuk-summary-list__row')].map((row) => [
    row.querySelector('dt')?.textContent,
    row.querySelector('dd')?.textContent,
  ]);
}

it('uses rolling mortality figures and chart with the multi-year unavailable trend', () => {
  const rolling = [92.3, 94, 95, 110, 122, 125.6, 118, 109.6].map((value, index) => ({
    ...observation(value),
    fromDate: `${2015 + index}-01-01`,
    toDate: `${2017 + index}-12-31`,
    count: 186_922,
  }));
  const annual = [140, 130, 120, 110, 105].map((value, index) => ({
    ...observation(value),
    fromDate: `${2020 + index}-01-01`,
    toDate: `${2020 + index}-12-31`,
    count: 60_825,
  }));
  const doc = card([...annual, ...rolling].reverse(), {
    unit: 'per 100,000',
    polarity: 'lower-is-better',
  });
  expect(summary(doc)).toEqual([
    ['Most recent period', '2022 to 2024'],
    ['Count', '186,922'],
    ['Calculated value', '109.6 per 100,000'],
    ['Trend (last 5 periods)', 'Trend unavailable (multi-year periods)'],
  ]);
  expect(doc.querySelectorAll('.govuk-summary-list__value')[2]?.innerHTML).toBe(
    '109.6 <span class="govuk-hint">per 100,000</span>',
  );
  expect(doc.querySelector('.fphd-trend-reason')?.textContent).toBe('multi-year periods');
  expect(doc.querySelector('desc')?.textContent).toBe(
    'Indicator 108, England: rose from 92.3 per 100,000 in 2015 to 2017, peaked at 125.6 in 2020 to 2022, and has since decreased to 109.6 in 2022 to 2024',
  );
  expect(doc.querySelector('.fphd-sparkline__endpoints')?.textContent).toBe(
    '92.3per 100,000in 2015-17109.6per 100,000in 2022-24',
  );
});

it('shows the prevalence count and expands summary and accessible financial years', () => {
  const doc = card(
    [6.8, 6.9, 7, 7.1, 7.2, 7.4, 7.6, 7.9].map((value, index) => ({
      ...observation(value),
      fromDate: `${2017 + index}-04-01`,
      toDate: `${2018 + index}-03-31`,
      count: 4_109_134,
      denominator: Math.round((4_109_134 * 100) / value),
      lowerCi95: value - 0.02,
      upperCi95: value + 0.02,
    })),
    { polarity: 'no-polarity', yearType: publicYearType('financial', null) },
  );
  expect(summary(doc)).toEqual([
    ['Most recent period', '2024 to 2025'],
    ['Count', '4,109,134'],
    ['Calculated value', '7.9%'],
    ['Trend (last 5 periods)', 'Increasing'],
  ]);
  expect(doc.querySelector('desc')?.textContent).toBe(
    'Indicator 108, England: rising from 6.8% in 2017 to 2018, to 7.9% in 2024 to 2025',
  );
  expect(doc.querySelector('.fphd-sparkline__endpoints')?.textContent).toBe(
    '6.8%in 2017/187.9%in 2024/25',
  );
  expect(doc.querySelectorAll('.govuk-summary-list__value')[2]?.innerHTML).toBe('7.9%');
});

it.each(['per 1,000', 'per 1,000 live births'])(
  'shows the source unit %s in the captions, value and description',
  (unit) => {
    const doc = card(
      [3.9, 4.2].map((value, index) => ({
        ...observation(value),
        fromDate: `${2021 + index}-01-01`,
        toDate: `${2023 + index}-12-31`,
        count: 7117,
      })),
      { name: 'Infant mortality rate', unit },
    );
    expect(summary(doc).slice(0, 3)).toEqual([
      ['Most recent period', '2022 to 2024'],
      ['Count', '7,117'],
      ['Calculated value', `4.2 ${unit}`],
    ]);
    expect(doc.querySelector('desc')?.textContent).toBe(
      `Infant mortality rate, England: rising from 3.9 ${unit} in 2021 to 2023, to 4.2 in 2022 to 2024`,
    );
    expect(
      [...doc.querySelectorAll('.fphd-sparkline__endpoints > span')].map((el) => el.innerHTML),
    ).toEqual([`3.9<br>${unit}<br>in 2021-23`, `4.2<br>${unit}<br>in 2022-24`]);
  },
);

it('leaves the trend unavailable when recent periods lack the intervals it needs', () => {
  const annual = Array.from({ length: 15 }, (_, index) => ({
    ...observation(index + 1),
    ...((index >= 5 && index <= 11) || index === 14 ? { lowerCi95: null, upperCi95: null } : {}),
    fromDate: `${2010 + index}-01-01`,
    toDate: `${2010 + index}-12-31`,
  }));
  const doc = card(annual, {});
  expect(summary(doc)[3]).toEqual([
    'Trend (last 5 periods)',
    'Trend unavailable (not enough data points)',
  ]);
});

it.each([0, 7.9])('uses the latest non-null value %s when the history ends in gaps', (value) => {
  const doc = card(
    [6.8, 7.1, value, null, null].map((value, index) => ({
      ...observation(),
      value,
      count: value === null ? null : 4_109_134,
      fromDate: `${2020 + index}-01-01`,
      toDate: `${2020 + index}-12-31`,
    })),
    {},
  );
  expect(summary(doc).slice(0, 3)).toEqual([
    ['Most recent period', '2022'],
    ['Count', '4,109,134'],
    ['Calculated value', `${value.toFixed(1)}%`],
  ]);
  expect(doc.querySelector('desc')?.textContent).toContain('No data for 2023, 2024.');
  expect(doc.querySelector('.fphd-sparkline__endpoints')?.textContent).toContain('in 2022');
});

it('shows no data when every observation is a null gap', () => {
  const doc = card([{ ...observation(), value: null, count: null }], {});
  expect(summary(doc).slice(0, 3)).toEqual([
    ['Most recent period', 'No data'],
    ['Count', 'No data'],
    ['Calculated value', 'No data'],
  ]);
});

it('keeps the trend on the displayed period type for indicators with sex and period breakout rows', () => {
  const annual = [1, 2, 3, 4, 5].map((value, index) => ({
    ...observation(value, [sex('Female')]),
    fromDate: `${2020 + index}-01-01`,
    toDate: `${2020 + index}-12-31`,
  }));
  const rolling = annual.map((point, index) => ({
    ...point,
    value: 100 - index * 5,
    toDate: `${2022 + index}-12-31`,
  }));
  const doc = card([...annual, ...rolling], {});
  expect(summary(doc)[0]).toEqual(['Most recent period', '2024 to 2026']);
  expect(summary(doc)[3]).toEqual([
    'Trend (last 5 periods)',
    'Trend unavailable (multi-year periods)',
  ]);
});

it.each([
  [1234, '1,234'],
  [0, '0'],
  [null, 'No data'],
])('shows Count for count %s without adding another measure row', (count, expected) => {
  const doc = card([{ ...observation(), count }], {});
  expect(summary(doc)).toHaveLength(4);
  expect(summary(doc)[1]).toEqual(['Count', expected]);
  expect(doc.querySelector('svg')).toBeNull();
  expect(doc.querySelector('.fphd-topic-highlight__no-trend')?.textContent).toContain(
    'No trend available',
  );
});

it('keeps all four summary labels when there are no observations', () => {
  const doc = card([], {});
  expect(summary(doc)).toEqual([
    ['Most recent period', 'No data'],
    ['Count', 'No data'],
    ['Calculated value', 'No data'],
    ['Trend (last 5 periods)', 'Trend unavailable (not enough data points)'],
  ]);
  expect(doc.querySelectorAll('.govuk-summary-list__value')[3]?.innerHTML).toBe(
    '<span class="govuk-hint govuk-!-margin-bottom-0">Trend unavailable <br>(<span class="fphd-trend-reason">not enough data points</span>)</span>',
  );
  expect(doc.querySelector('svg')).toBeNull();
});

function overviewText(doc: Document) {
  return {
    heading: doc.querySelector('h2.govuk-heading-m')?.textContent,
    intro: doc.querySelector('h2.govuk-heading-m + .govuk-body')?.textContent,
    note: doc.querySelector('.govuk-inset-text')?.textContent ?? null,
    cardArea: doc.querySelector('.fphd-topic-highlight h3 .govuk-hint')?.textContent ?? null,
  };
}

it('names England and the topic total when no area is chosen', () => {
  expect(overviewText(card([], {}, { trends: { ...TRENDS, total: 3 } }))).toEqual({
    heading: 'Diabetes has 3 indicators in total',
    intro: 'In England, the trend over the last 5 data points is:',
    note: null,
    cardArea: null,
  });
});

it('counts a single indicator in the singular', () => {
  expect(overviewText(card([], {}, { trends: { ...TRENDS, total: 1 } })).heading).toBe(
    'Diabetes has 1 indicator in total',
  );
});

it('names the chosen area in the heading, intro and each highlighted card', () => {
  const doc = card([], {}, { area: { code: 'E10000032', name: 'West Sussex' } });
  expect(overviewText(doc)).toEqual({
    heading: 'Diabetes has 1 indicator in West Sussex',
    intro: 'In West Sussex, the trend over the last 5 data points is:',
    note: null,
    cardArea: 'in West Sussex',
  });
});

it('links to every indicator it counts, keeping the area but not filters from another tab', () => {
  const doc = card(
    [],
    {},
    {
      search: {
        ...EMPTY_SEARCH_STATE,
        q: 'missing',
        sources: ['Example source'],
        gaCodes: ['E10000032'],
      } as Props['overview']['search'],
      area: { code: 'E10000032', name: 'West Sussex' },
    },
  );
  const link = [...doc.querySelectorAll('a')].find((a) => a.textContent?.startsWith('View all'));
  expect(link?.getAttribute('href')).toBe('/topics/diabetes?tab-topic=data&ga=E10000032');
});

it('says the chosen area has no indicators, and shows nothing else, when it has no data', () => {
  const doc = card([], {}, { unavailableArea: 'Westminster', trends: { ...TRENDS, total: 2 } });
  expect(overviewText(doc)).toEqual({
    heading: 'Diabetes has 0 indicators in Westminster',
    intro: undefined,
    note: null,
    cardArea: null,
  });
  expect(doc.querySelector('.fphd-topic-trend-counts')).toBeNull();
  expect(doc.body.textContent).not.toMatch(/View all diabetes indicators|Highlighted indicators/);
  expect(doc.querySelector('.fphd-topic-highlight')).toBeNull();
});

it('leaves out the highlights when there are no indicators to show', () => {
  const doc = card([], {}, { highlights: [] });

  expect(doc.body.textContent).toMatch(/View all diabetes indicators/);
  expect(doc.body.textContent).not.toMatch(/Highlighted indicators/);
});

it('introduces the overview with the overview summary', () => {
  const doc = card([observation(1)], {});

  expect(doc.querySelector('.fphd-topic-overview p.govuk-body')?.textContent).toBe(
    'About diabetes',
  );
});

it('shows the overview summary as Markdown, with its links and lists', () => {
  const doc = card(
    [observation(1)],
    {},
    {},
    'Read [the guidance](https://www.gov.uk/guidance).\n\n- one point\n- another',
  );
  const overview = doc.querySelector('.fphd-topic-overview');

  expect(overview?.querySelector('a[href="https://www.gov.uk/guidance"]')?.textContent).toBe(
    'the guidance',
  );
  expect(
    [...(overview?.querySelectorAll('ul.govuk-body li') ?? [])].map((li) => li.textContent),
  ).toEqual(['one point', 'another']);
});

it('leaves out the introduction for a topic with no overview summary', () => {
  const doc = card([observation(1)], {}, {}, '');

  expect(
    [...doc.querySelectorAll('.fphd-topic-overview p.govuk-body')].filter(
      (paragraph) => paragraph.textContent === '',
    ),
  ).toEqual([]);
});
