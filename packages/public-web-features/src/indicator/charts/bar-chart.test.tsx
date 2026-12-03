// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { cloneElement, type ReactElement, type Ref } from 'react';
import { createRoutesStub } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { benchmarkJudgement } from '../data.ts';
import { sexedInequalities } from '../inequalities.testing.ts';
import { inequalityTableModel } from '../inequalities.ts';
import { InequalitiesTab } from '../inequalities-tab.tsx';
import type { SelectedIndicator } from '../loader.ts';
import { deprivation, indicatorDetail, observation } from '../view.testing.ts';
import { InequalitiesChart } from './bar-chart.tsx';

vi.mock('./chart-elements.tsx', async (original) => ({
  ...(await original<typeof import('./chart-elements.tsx')>()),
  ChartCanvas: ({
    children,
    chartRef,
  }: {
    children: (id: string) => ReactElement;
    chartRef: Ref<HTMLDivElement>;
  }) => (
    <div ref={chartRef}>
      {cloneElement(children('description') as ReactElement<{ width: number; height: number }>, {
        width: 640,
        height: 400,
      })}
    </div>
  ),
}));

afterEach(cleanup);

it('omits the line and comparisons when no England benchmark exists', () => {
  const { container } = render(
    <InequalitiesChart
      id="inequalities"
      observations={[8, 12].map((value) => ({
        ...observation(value, [{ ...deprivation, value: `Decile ${value}` }]),
        comparison: 'none',
      }))}
      indicator={indicatorDetail(108, { unit: '%' })}
      confidence="none"
      benchmark={null}
      areaName="Cornwall"
    />,
  );
  expect(container.querySelector('.recharts-reference-line-line')).toBeNull();
  expect(container.textContent).not.toContain('average');
  expect(container.textContent).toContain('No England benchmark is available for this selection.');
  expect(screen.queryByRole('list', { name: 'Comparison key' })).toBeNull();
});

it('draws the deciles in decile order, whatever their values', () => {
  const { container } = render(
    <InequalitiesChart
      id="inequalities"
      observations={[12, 8, 15, 9].map((value, index) => ({
        ...observation(value, [
          { ...deprivation, value: `Decile ${index + 1}`, sortOrder: index + 1 },
        ]),
        comparison: 'none',
      }))}
      indicator={indicatorDetail(108, { unit: '%' })}
      confidence="none"
      benchmark={null}
      areaName="Cornwall"
    />,
  );
  expect(
    [...container.querySelectorAll('text.recharts-text > title')].map((title) => title.textContent),
  ).toEqual(['Decile 1', 'Decile 2', 'Decile 3', 'Decile 4']);
  expect(
    [...container.querySelectorAll('.fphd-bar-value')].map((label) => label.textContent),
  ).toEqual(['12.0%', '8.0%', '15.0%', '9.0%']);
});

function ethnicGroupsIndicator(): SelectedIndicator {
  const period = { fromDate: '2018-04-01', toDate: '2019-03-31' };
  const england = { ...observation(56.5), ...period, count: 50732 };
  const groups = [
    ['Chinese', 68.5, 58.1, 77.4],
    ['Mixed', 61.1, 59.4, 62.8],
    ['Unknown', 55.0, 50.9, 59.0],
    ['Black', 64.3, 62.5, 66.1],
    ['Asian', 62.7, 60.9, 64.4],
    ['Other', 57.8, 54.7, 60.9],
    ['White', 54.3, 53.7, 54.9],
  ] as const;
  return {
    detail: indicatorDetail(90632),
    areaData: [
      {
        areaCode: 'E92000001',
        areaName: 'England',
        observations: [
          england,
          ...groups.map(([name, value, lower, upper], index) => ({
            ...observation(value, [
              {
                type: 'Ethnic groups',
                value: name,
                dimensionClass: 'inequality',
                sortOrder: index,
              },
            ]),
            ...period,
            count: name === 'Chinese' ? 213 : null,
            lowerCi95: name === 'Unknown' ? 54.8 : lower,
            upperCi95: name === 'Unknown' ? 55.2 : upper,
            lowerCi998: lower,
            upperCi998: upper,
          })),
        ],
      },
    ],
  };
}

function renderInequalities(primary: SelectedIndicator, search = '') {
  const Routes = createRoutesStub([
    { path: '/', Component: () => <InequalitiesTab primary={primary} /> },
  ]);
  return render(<Routes initialEntries={[`/${search}`]} />);
}

it.each([
  ['Female', 20],
  ['Male', 40],
  ['Unpublished', 50],
] as const)(
  'draws the %s England benchmark line from the validated sex selection',
  (sexValue, benchmark) => {
    renderInequalities(sexedInequalities(), `?sex-90632=${sexValue}&ic-90632=Ethnic+groups`);
    const chart = screen.getByRole('region', { name: /^Inequalities:/ });
    expect(chart.textContent).toContain(`England average ${benchmark}.0%`);
    expect(chart.querySelector('.recharts-reference-line-line')).toBeTruthy();
    expect(chart.querySelectorAll('.recharts-bar-rectangle path')).toHaveLength(2);
  },
);

function expectMatchingInequalityJudgements(primary: SelectedIndicator, search: string) {
  const model = inequalityTableModel(primary, new URLSearchParams(search));
  const chart = screen.getByRole('region', { name: /^Inequalities:/ });
  const table = screen.getByRole('table');
  const labels = new Map(
    [...chart.querySelectorAll('.fphd-chart-key li')].map((item) => [
      item.querySelector('rect')?.getAttribute('fill'),
      item.textContent,
    ]),
  );
  const expectedLabels = {
    better: 'Better than England',
    similar: 'Similar to England',
    worse: 'Worse than England',
    higher: 'Higher than England',
    lower: 'Lower than England',
    none: '',
  };
  const colours = {
    better: '#8ed973',
    similar: primary.detail.polarity === 'no-polarity' ? '#698AAB' : '#ffc000',
    worse: '#c00000',
    higher: '#0E3F69',
    lower: '#CEE0F3',
    none: '#505a5f',
  };
  const bars = [...chart.querySelectorAll('.recharts-bar-rectangle path')];
  const categoryName = (row: (typeof model.rows)[number]) =>
    row.dimensions.find(({ type }) => type === model.category)?.value ?? '';
  // The bars run in the table's order, not by value.
  expect(
    [...chart.querySelectorAll('text.recharts-text > title')].map((title) => title.textContent),
  ).toEqual(model.rows.map(categoryName));
  const judgementLevel =
    model.comparisonConfidence === 'none'
      ? model.confidenceLevels.includes('99.8')
        ? '99.8'
        : '95'
      : model.comparisonConfidence;
  expect(bars).toHaveLength(model.rows.length);
  model.rows.forEach((row, index) => {
    const judgement = benchmarkJudgement(
      row,
      model.benchmark?.value ?? null,
      primary.detail,
      judgementLevel,
    );
    const name = categoryName(row);
    const tableRow = within(table).getByRole('rowheader', { name }).closest('tr');
    const tableLabel = tableRow?.lastElementChild?.textContent;
    expect(tableLabel, name).toBe(expectedLabels[judgement]);
    const fill = bars[index]?.getAttribute('fill');
    expect(fill, name).toBe(colours[judgement]);
    expect(labels.get(fill), name).toBe(tableLabel || 'Not compared with England');
  });
  const englandRow = within(table).getByRole('rowheader', { name: 'England' }).closest('tr');
  expect(englandRow?.textContent).toContain('50,732');
  const englandValue = englandRow?.children[2]?.textContent;
  expect(englandValue).toBe('56.5%');
  expect(chart.textContent).toContain(`England average ${englandValue}`);
  expect(chart.querySelector('.recharts-reference-line-line')).toBeTruthy();
  return model;
}

it('uses the 90632 England observation instead of the unweighted ethnic group mean', () => {
  const primary = ethnicGroupsIndicator();
  renderInequalities(primary);
  expect(screen.getByRole('region', { name: /^Inequalities:/ }).textContent).toContain(
    'England average 56.5%',
  );
  const model = expectMatchingInequalityJudgements(primary, '');
  expect(model.comparisonConfidence).toBe('99.8');
  expect(model.rows.map(({ comparison }) => comparison)).toEqual([
    'better',
    'better',
    'similar',
    'better',
    'better',
    'similar',
    'worse',
  ]);
});

it.each(['', '?ci-90632=95', '?ci-90632=99.8', '?ci-90632=none'])(
  'matches the table at every confidence selection: %s',
  (search) => {
    const primary = ethnicGroupsIndicator();
    renderInequalities(primary, search);
    const model = expectMatchingInequalityJudgements(primary, search);
    expect(model.rows[2]?.comparison).toBe(search.endsWith('=95') ? 'worse' : 'similar');
  },
);

it.each([
  ['lower-is-better', 'Confidence intervals overlapping reference value'],
  ['no-polarity', 'Confidence intervals overlapping reference value'],
  ['no-comparison-possible', 'Confidence intervals overlapping reference value'],
  [null, 'Confidence intervals overlapping reference value'],
  ['higher-is-better', 'Unsupported method'],
  ['lower-is-better', 'No comparison'],
  ['higher-is-better', null],
  ['no-polarity', null],
] as const)('matches polarity %s and comparator %s', (polarity, comparatorMethod) => {
  const primary = ethnicGroupsIndicator();
  primary.detail = { ...primary.detail, polarity, comparatorMethod };
  renderInequalities(primary);
  expectMatchingInequalityJudgements(primary, '');
});

it.each(['95', '99.8'] as const)(
  'requires the selected %s interval without falling back',
  (level) => {
    const primary = ethnicGroupsIndicator();
    const chinese = primary.areaData[0]?.observations[1];
    if (!chinese) throw new Error('Missing Chinese test observation');
    if (level === '95') {
      chinese.lowerCi95 = null;
      chinese.upperCi95 = null;
    } else {
      chinese.lowerCi998 = null;
      chinese.upperCi998 = null;
    }
    const search = `?ci-90632=${level}`;
    renderInequalities(primary, search);
    expect(expectMatchingInequalityJudgements(primary, search).rows[0]?.comparison).toBe('none');
  },
);

it('does not apply a similar band when the selected interval excludes England by less than 0.5', () => {
  const primary = ethnicGroupsIndicator();
  const chinese = primary.areaData[0]?.observations[1];
  if (!chinese) throw new Error('Missing Chinese test observation');
  Object.assign(chinese, { value: 56.7, lowerCi998: 56.6, upperCi998: 56.8 });
  renderInequalities(primary);
  expect(expectMatchingInequalityJudgements(primary, '').rows[0]?.comparison).toBe('better');
});

it.each(['missing', 'period', 'segment', 'null-value'])(
  'shows unavailable comparisons without inventing an average when England is %s',
  (reason) => {
    const primary = ethnicGroupsIndicator();
    const area = primary.areaData[0];
    const england = area?.observations[0];
    if (!area || !england) throw new Error('Missing England test observation');
    if (reason === 'missing') area.observations = area.observations.slice(1);
    if (reason === 'period') england.fromDate = '2017-04-01';
    if (reason === 'segment')
      england.dimensions = [{ type: 'Age', value: '18+', dimensionClass: 'core', sortOrder: 0 }];
    if (reason === 'null-value') england.value = null;
    // Keep the breakdown's baseline independent of an unavailable England headline.
    primary.areaData.push({
      areaCode: 'A',
      areaName: 'Area A',
      observations: [observation(10), ...area.observations.slice(reason === 'missing' ? 0 : 1)],
    });
    renderInequalities(primary, '?ig-90632=A');
    const chart = screen.getByRole('region', { name: /^Inequalities:/ });
    expect(chart.querySelector('.recharts-reference-line-line')).toBeNull();
    expect(within(chart).queryByRole('list', { name: 'Comparison key' })).toBeNull();
    expect(chart.textContent).toContain('No England benchmark is available for this selection.');
    expect(chart.textContent).not.toContain('average');
    expect(
      [...chart.querySelectorAll('.recharts-bar-rectangle path')].map((bar) =>
        bar.getAttribute('fill'),
      ),
    ).toEqual(Array(7).fill('#12436d'));
    const table = screen.getByRole('table');
    const rows = [...table.querySelectorAll('tbody tr')];
    expect(rows[0]?.children[2]?.textContent).toBe('No data');
    expect(rows.slice(1).map((row) => row.lastElementChild?.textContent)).toEqual(
      Array(7).fill(''),
    );
  },
);
