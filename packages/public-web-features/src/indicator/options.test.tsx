// @vitest-environment jsdom

import { publishedAgeChoice } from '@fphd/utils/observation-series';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, createRoutesStub, RouterProvider, useLocation } from 'react-router';
import { afterEach, expect, it } from 'vitest';
import { selectedBenchmarks } from './benchmarks.ts';
import { BenchmarksPanel, PanelOptionsPanel, usePanelOptions } from './options.tsx';
import { selectedTrendColumns } from './trend.ts';

afterEach(cleanup);

it.each([
  ['absent', undefined],
  ['empty', []],
  ['single', ['65+ yrs']],
  ['multiple', ['All ages', '65+ yrs']],
] as const)(
  'preserves age on a server-rendered native sex-switch submit with %s age options',
  (_, ageOptions) => {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <PanelOptionsPanel
              label="Options"
              scope={108}
              confidenceLevels={[]}
              sexes={['Female', 'Male']}
              age={ageOptions ? { options: [...ageOptions], value: '65+ yrs' } : undefined}
              showConfidence={false}
              options={{
                benchmarks: [],
                confidence: 'none',
                periodType: 'all',
                sex: 'Female',
                age: '65+ yrs',
              }}
              onChange={() => {}}
              target={{
                tabParam: 'tab-indicator',
                tabValue: 'indicator',
                anchor: 'indicator-data',
              }}
            />
          ),
        },
      ],
      { initialEntries: ['/?sex-108=Female&age-108=65%2B+yrs'] },
    );
    const html = renderToStaticMarkup(<RouterProvider router={router} />);
    router.dispose();
    const document = new DOMParser().parseFromString(html, 'text/html');
    const form = document.querySelector('form');
    if (!form) throw new Error('Options form missing');
    const sex = form.querySelector<HTMLSelectElement>('select[name="sex-108"]');
    if (!sex) throw new Error('Sex select missing');
    sex.value = 'Male';
    const hasAgeSelect = (ageOptions?.length ?? 0) > 1;
    expect(form.querySelector('select[name="age-108"]') !== null).toBe(hasAgeSelect);
    expect(form.querySelectorAll('input[type="hidden"][name="age-108"]')).toHaveLength(
      hasAgeSelect ? 0 : 1,
    );
    const submitted = () => {
      const params = new URLSearchParams();
      for (const [name, value] of new FormData(form)) params.append(name, String(value));
      return params;
    };
    expect(submitted().getAll('age-108')).toEqual(['65+ yrs']);
    expect(submitted().getAll('sex-108')).toEqual(['Male']);
    const groupings = [
      { sex: 'Female', age: '65+ yrs', yearRange: 1, periodKind: 'annual' as const },
      { sex: 'Male', age: 'All ages', yearRange: 1, periodKind: 'annual' as const },
      { sex: 'Male', age: '65+ yrs', yearRange: 1, periodKind: 'annual' as const },
    ];
    expect(publishedAgeChoice([], groupings, submitted().get('age-108') ?? '', 'Male')).toEqual({
      options: ['All ages', '65+ yrs'],
      value: '65+ yrs',
    });
    const age = form.querySelector<HTMLSelectElement>('select[name="age-108"]');
    if (age) {
      age.value = 'All ages';
      expect(submitted().getAll('age-108')).toEqual(['All ages']);
    }
  },
);

function benchmarkRoutes(region = true) {
  return createRoutesStub([
    {
      path: '/',
      Component: () => {
        const [options, update] = usePanelOptions(108);
        const location = useLocation();
        return (
          <>
            <BenchmarksPanel
              choices={options.benchmarks}
              onChange={(benchmarks) => update({ ...options, benchmarks })}
              region={region}
              scope={108}
              target={{
                tabParam: 'tab-indicator',
                tabValue: 'indicator',
                anchor: 'indicator-data',
              }}
            />
            <output>{location.search}</output>
          </>
        );
      },
    },
  ]);
}

it('toggles both benchmarks independently and retains an explicit empty choice', async () => {
  const Routes = benchmarkRoutes();
  render(<Routes initialEntries={['/?as=E08000003&sex-108=Male']} />);
  const england = screen.getByRole('checkbox', { name: 'England' });
  const region = screen.getByRole('checkbox', { name: 'Statistical regions' });
  const params = () => new URLSearchParams(screen.getByRole('status').textContent ?? '');
  fireEvent.click(region);
  await waitFor(() => expect(params().getAll('cmp-108')).toEqual(['region']));
  fireEvent.click(england);
  await waitFor(() => expect(params().getAll('cmp-108')).toEqual(['england', 'region']));
  fireEvent.click(england);
  await waitFor(() => expect(params().getAll('cmp-108')).toEqual(['region']));
  fireEvent.click(region);
  await waitFor(() => expect(params().getAll('cmp-108')).toEqual(['']));
  expect(params().get('sex-108')).toBe('Male');
  expect(params().get('as')).toBe('E08000003');
});

it('submits checked benchmarks with one sentinel and preserves none when all are unticked', () => {
  const Routes = benchmarkRoutes();
  render(
    <Routes
      initialEntries={[
        '/?as=E06000052&tier-E06000052=lower&cmp-108=region&cmp-108=england&columns-108=value',
      ]}
    />,
  );
  const checkbox = screen.getByRole('checkbox', { name: 'England' });
  const form = checkbox.closest('form');
  if (!form) throw new Error('Benchmark form missing');
  const submitted = () => {
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form)) params.append(name, String(value));
    return params;
  };
  expect(submitted().getAll('cmp-108')).toEqual(['', 'england', 'region']);
  expect(selectedBenchmarks(submitted(), 108)).toEqual(['england', 'region']);
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    input.checked = false;
  expect(submitted().getAll('cmp-108')).toEqual(['']);
  expect(selectedBenchmarks(submitted(), 108)).toEqual([]);
  expect(submitted().get('tier-E06000052')).toBe('lower');
  expect(submitted().get('columns-108')).toBe('value');
  const fieldset = form.querySelector('fieldset');
  expect(fieldset?.querySelector('legend')?.className).toBe(
    'govuk-fieldset__legend govuk-visually-hidden',
  );
  expect(fieldset?.getAttribute('aria-describedby')).toBe(form.querySelector('.govuk-hint')?.id);
  expect(form.querySelector('.govuk-checkboxes--small')?.getAttribute('data-module')).toBe(
    'govuk-checkboxes',
  );
});

it('offers only England when no selected area has a statistical region', () => {
  const Routes = benchmarkRoutes(false);
  render(<Routes initialEntries={['/']} />);
  expect(screen.getByRole('checkbox', { name: 'England' })).toBeTruthy();
  expect(screen.queryByRole('checkbox', { name: 'Statistical regions' })).toBeNull();
});

it.each(['', 'columns-108=value,minmax', 'columns-108=none'])(
  'preserves the effective columns in a no-benchmark form submission for %s',
  (query) => {
    const available = ['count', '95'];
    const columns = selectedTrendColumns(new URLSearchParams(query), 108, available);
    const Routes = createRoutesStub([
      {
        path: '/',
        Component: () => (
          <PanelOptionsPanel
            label="Options"
            scope={108}
            columns={columns}
            onColumnsChange={() => {}}
            rangeBenchmarks={false}
            measures={['count']}
            confidenceLevels={['95']}
            sexes={[]}
            showConfidence
            options={{ benchmarks: [], confidence: 'none', periodType: 'all', sex: '' }}
            onChange={() => {}}
            target={{ tabParam: 'tab-indicator', tabValue: 'indicator', anchor: 'indicator-data' }}
          />
        ),
      },
    ]);
    render(<Routes initialEntries={[`/?${query}`]} />);
    expect(screen.queryByRole('checkbox', { name: 'Minimum/Maximum values' })).toBeNull();
    const form = screen.getByRole('checkbox', { name: 'Calculated value' }).closest('form');
    if (!form) throw new Error('Options form missing');
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form)) params.append(name, String(value));
    expect(selectedTrendColumns(params, 108, available)).toEqual(columns);
    params.set('cmp-108', 'england');
    expect(selectedTrendColumns(params, 108, available)).toEqual(columns);
  },
);

it('preserves selections for absent controls in a form submission', () => {
  const Routes = createRoutesStub([
    {
      path: '/',
      Component: () => (
        <PanelOptionsPanel
          label="Options"
          scope={108}
          confidenceLevels={[]}
          sexes={[]}
          showConfidence={false}
          options={{
            benchmarks: [],
            confidence: '95',
            periodType: '3-year',
            sex: 'Female',
          }}
          onChange={() => {}}
          target={{ tabParam: 'tab-indicator', tabValue: 'indicator', anchor: 'indicator-data' }}
        />
      ),
    },
  ]);
  render(
    <Routes
      initialEntries={['/?ci-108=95&sex-108=Female&pt-108=3-year&cr-108=yes&cr-compare=no']}
    />,
  );
  const form = screen.getByText('Options').closest('details')?.querySelector('form');
  expect(form).toBeTruthy();
  if (!form) throw new Error('Options form missing');
  const submitted = new FormData(form);
  expect(submitted.getAll('ci-108')).toEqual(['95']);
  expect(submitted.getAll('sex-108')).toEqual(['Female']);
  expect(submitted.getAll('pt-108')).toEqual(['3-year']);
  expect(submitted.has('cr-108')).toBe(false);
  expect(submitted.has('cr-compare')).toBe(false);
});

it.each([108, 'compare'] as const)(
  'drops obsolete range options on a %s option change',
  async (scope) => {
    const Routes = createRoutesStub([
      {
        path: '/',
        Component: () => {
          const [options, update] = usePanelOptions(scope);
          const location = useLocation();
          return (
            <>
              <button type="button" onClick={() => update({ ...options, sex: 'Male' })}>
                Change sex
              </button>
              <output>{location.search}</output>
            </>
          );
        },
      },
    ]);
    render(<Routes initialEntries={['/?cr-108=yes&cr-compare=no&as=E08000003']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change sex' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain(`sex-${scope}=Male`),
    );
    const params = new URLSearchParams(screen.getByRole('status').textContent ?? '');
    expect(params.has('cr-108')).toBe(false);
    expect(params.has('cr-compare')).toBe(false);
    expect(params.has(`cmp-${scope}`)).toBe(false);
    expect(params.get('as')).toBe('E08000003');
  },
);

it.each([108, 'compare'] as const)(
  'keeps every benchmark when changing another option in scope %s',
  async (scope) => {
    const Routes = createRoutesStub([
      {
        path: '/',
        Component: () => {
          const [options, update] = usePanelOptions(scope);
          const location = useLocation();
          return (
            <>
              <button type="button" onClick={() => update({ ...options, sex: 'Male' })}>
                Change sex
              </button>
              <output>{location.search}</output>
            </>
          );
        },
      },
    ]);
    render(
      <Routes initialEntries={[`/?cmp-${scope}=&cmp-${scope}=region&cmp-${scope}=england`]} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change sex' }));
    await waitFor(() =>
      expect(
        new URLSearchParams(screen.getByRole('status').textContent ?? '').get(`sex-${scope}`),
      ).toBe('Male'),
    );
    expect(
      selectedBenchmarks(new URLSearchParams(screen.getByRole('status').textContent ?? ''), scope),
    ).toEqual(['england', 'region']);
  },
);

it('submits visible controls once without hidden copies of their previous values', () => {
  const Routes = createRoutesStub([
    {
      path: '/',
      Component: () => (
        <PanelOptionsPanel
          label="Options"
          scope={108}
          confidenceLevels={['95']}
          period={{ options: ['1-year', '3-year'], value: '3-year' }}
          sexes={['Female', 'Male']}
          showConfidence
          options={{
            benchmarks: [],
            confidence: '95',
            periodType: '3-year',
            sex: 'Female',
          }}
          onChange={() => {}}
          target={{ tabParam: 'tab-indicator', tabValue: 'indicator', anchor: 'indicator-data' }}
        />
      ),
    },
  ]);
  render(<Routes initialEntries={['/?ci-108=95&sex-108=Female&pt-108=3-year']} />);
  const form = screen.getByLabelText('Select sex').closest('form');
  if (!form) throw new Error('Options form missing');
  const submitted = new FormData(form);
  expect(submitted.getAll('ci-108')).toEqual(['95']);
  expect(submitted.getAll('sex-108')).toEqual(['Female']);
  expect(submitted.getAll('pt-108')).toEqual(['3-year']);
});

function periodPanel(accordion: boolean, notice: string | null) {
  const Routes = createRoutesStub([
    {
      path: '/',
      Component: () => (
        <PanelOptionsPanel
          accordion={accordion}
          label="Options"
          scope={108}
          confidenceLevels={[]}
          period={{ options: ['3-year'], value: '3-year', notice }}
          sexes={[]}
          showConfidence={false}
          options={{ benchmarks: [], confidence: 'none', periodType: '1-year', sex: '' }}
          onChange={() => {}}
          target={{ tabParam: 'tab-indicator', tabValue: 'indicator', anchor: 'indicator-data' }}
        />
      ),
    },
  ]);
  render(<Routes initialEntries={['/?pt-108=1-year']} />);
}

it('offers the period types it is given and shows the period type in use', () => {
  periodPanel(false, null);
  const select = screen.getByLabelText<HTMLSelectElement>('Type of time period');
  expect([...select.options].map(({ text }) => text)).toEqual(['3 year rolling average']);
  expect(select.value).toBe('3-year');
});

it('announces why the chart shows another period type than the one chosen', () => {
  const notice = 'Showing 3 year rolling averages because Oxford has no 1 year data.';
  periodPanel(false, notice);
  expect(screen.getByRole('status').textContent).toBe(notice);
});

it('keeps an empty status for the period notice so a later notice is announced', () => {
  periodPanel(false, null);
  expect(screen.getByRole('status').textContent).toBe('');
});

it('shows the period notice in the table options without announcing it a second time', () => {
  const notice = 'Showing 3 year rolling averages because Oxford has no 1 year data.';
  periodPanel(true, notice);
  expect(screen.getByText(notice)).toBeTruthy();
  expect(screen.queryByRole('status')).toBeNull();
});

it.each([
  ['5-year', '5-year'],
  ['7-year', '7-year'],
  ['2-year', 'all'],
  ['9007199254740991-year', 'all'],
  ['0-year', 'all'],
  ['-5-year', 'all'],
  ['5.5-year', 'all'],
  ['05-year', 'all'],
  ['invalid', 'all'],
])('reads pt-108=%s as %s', (requested, expected) => {
  const Routes = createRoutesStub([
    {
      path: '/',
      Component: () => {
        const [options] = usePanelOptions(108, ['5-year', '7-year']);
        return <output>{options.periodType}</output>;
      },
    },
  ]);
  render(<Routes initialEntries={[`/?pt-108=${requested}`]} />);
  expect(screen.getByRole('status').textContent).toBe(expected);
});

it('offers distinct labels and submits the selected five or seven year period', () => {
  const Routes = createRoutesStub([
    {
      path: '/',
      Component: () => {
        const [options, update] = usePanelOptions(108, ['3-year', '5-year', '7-year']);
        return (
          <PanelOptionsPanel
            label="Options"
            scope={108}
            confidenceLevels={[]}
            showConfidence={false}
            period={{ options: ['3-year', '5-year', '7-year'], value: options.periodType }}
            sexes={[]}
            options={options}
            onChange={update}
            target={{ tabParam: 'tab-indicator', tabValue: 'indicator', anchor: 'indicator-data' }}
          />
        );
      },
    },
  ]);
  render(<Routes initialEntries={['/?pt-108=5-year']} />);
  const select = screen.getByLabelText('Type of time period') as HTMLSelectElement;
  expect([...select.options].map(({ text }) => text)).toEqual([
    '3 year rolling average',
    '5 year rolling average',
    '7 year rolling average',
  ]);
  expect(select.value).toBe('5-year');
  const form = select.closest('form');
  if (!form) throw new Error('Options form missing');
  expect(new FormData(form).get('pt-108')).toBe('5-year');
  fireEvent.change(select, { target: { value: '7-year' } });
  expect(new FormData(form).get('pt-108')).toBe('7-year');
});
