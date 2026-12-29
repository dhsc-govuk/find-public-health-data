// @vitest-environment jsdom
import type { IndicatorOfInterest } from '@fphd/public-api-features/contract';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it } from 'vitest';
import { InterestSection, ordinal } from './interest.tsx';

afterEach(cleanup);

const area = { code: 'E08000003', name: 'Manchester', council: 'upper' as const };

function indicator(shortId: number, overrides: Partial<IndicatorOfInterest> = {}) {
  return {
    shortId,
    slug: `indicator-${shortId}`,
    name: `Indicator ${shortId}`,
    unit: null,
    yearType: null,
    polarity: 'lower-is-better',
    comparatorMethod: 'Confidence intervals overlapping reference value (95.0)',
    sex: null,
    fromDate: '2024-01-01',
    toDate: '2024-12-31',
    periodType: null,
    value: 20,
    lowerCi95: 18,
    upperCi95: 22,
    englandValue: 20,
    rank: null,
    persistentSince: null,
    ...overrides,
  } satisfies IndicatorOfInterest;
}

function show(rankedAreas: number, indicators: IndicatorOfInterest[]) {
  render(
    <MemoryRouter>
      <InterestSection
        area={area}
        interest={{ rankedAreas, indicators }}
        plural="upper-tier local authorities"
      />
    </MemoryRouter>,
  );
}

const card = (name: string) =>
  screen.getByRole('button', { name }).closest('.fphd-filter-card') as HTMLElement;

it('puts each indicator in the cards it belongs to, by rank', () => {
  show(153, [
    indicator(1, { englandValue: 10, rank: { best: 146, worst: 6, areas: 151 } }),
    indicator(2, {
      rank: { best: 150, worst: 2, areas: 151 },
      persistentSince: { fromDate: '2020-01-01', toDate: '2020-12-31', periodType: null },
    }),
    indicator(3, { englandValue: 30 }),
  ]);
  expect(
    within(card('Significantly better than England 1 indicator'))
      .getByRole('link', { hidden: true })
      .getAttribute('href'),
  ).toBe('/indicator/indicator-3?as=E08000003');
  expect(
    within(card('Significantly worse than England 1 indicator')).getByText('Indicator 1'),
  ).toBeTruthy();
  const worst = within(
    card('In the worst 10% of upper-tier local authorities in England 2 indicators'),
  );
  expect(worst.getAllByRole('link', { hidden: true }).map((link) => link.textContent)).toEqual([
    'Indicator 2',
    'Indicator 1',
  ]);
  expect(worst.getByText('2nd of 151')).toBeTruthy();
  expect(
    within(
      card(
        'Persistently in the worst 10% of upper-tier local authorities for the last 5 time points 1 indicator',
      ),
    ).getByText('In the worst 10% since 2020'),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', {
      name: 'In the best 10% of upper-tier local authorities in England No indicators',
    }),
  ).toBeTruthy();
});

it('gives no verdict where the comparison method has none', () => {
  show(153, [indicator(1, { englandValue: 10, comparatorMethod: 'No comparison' })]);
  expect(
    screen.getByRole('button', { name: 'Significantly worse than England No indicators' }),
  ).toBeTruthy();
});

it.each([
  [9, 'Not available, as there are too few upper-tier local authorities to rank.'],
  [0, 'Not available for upper-tier local authorities.'],
])('says why %i areas are not ranked', (rankedAreas, reason) => {
  show(rankedAreas, []);
  expect(screen.getAllByText(reason)).toHaveLength(4);
});

it.each([
  [1, '1st'],
  [2, '2nd'],
  [3, '3rd'],
  [4, '4th'],
  [11, '11th'],
  [12, '12th'],
  [13, '13th'],
  [21, '21st'],
  [111, '111th'],
])('writes %i as %s', (place, text) => {
  expect(ordinal(place)).toBe(text);
});

it('says which sex a figure is for when the indicator has none for everyone', () => {
  show(153, [
    indicator(1, { sex: 'Female', englandValue: 30 }),
    indicator(1, { sex: 'Male', englandValue: 30 }),
  ]);
  expect(
    within(card('Significantly better than England 1 indicator'))
      .getAllByRole('link', { hidden: true })
      .map((link) => link.textContent),
  ).toEqual(['Indicator 1 (Female)', 'Indicator 1 (Male)']);
});

it('links to the individual lower-tier council', () => {
  render(
    <MemoryRouter>
      <InterestSection
        area={{ code: 'E06000052', name: 'Cornwall', council: 'lower' }}
        plural="lower-tier local authorities"
        interest={{ rankedAreas: 300, indicators: [indicator(3, { englandValue: 30 })] }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText('Indicator 3').closest('a')?.getAttribute('href')).toBe(
    '/indicator/indicator-3?as=E06000052&tier-E06000052=lower',
  );
});
