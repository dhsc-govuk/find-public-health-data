import { expect, type Page, test } from '@playwright/test';
import { parse } from 'csv-parse/sync';

import {
  expectNoAccessibilityViolations,
  expectUniqueLandmarkNames,
} from '../support/accessibility.ts';
import { downloadFrom } from '../support/downloads.ts';
import {
  filterCard,
  MORTALITY_NAME,
  MORTALITY_PATH,
  openIndicatorPage,
} from '../support/indicator-page.ts';
import { INVITEE_STORAGE_STATE } from '../support/private-beta.ts';
import { answerTo } from '../support/summary-list.ts';

// The fills of the bars in the Compare areas table, for each way of colouring the areas.
const COMPARISON_FILL = /^(#8ED973|#FFC000|#C00000)$/;
const QUINTILE_FILL = /^(#C5EEE9|#84CAC2|#27A096|#027068|#004842)$/;

test.beforeEach(async ({ page }) => {
  await openIndicatorPage(page, MORTALITY_PATH);
});

test('includes every indicator section in the initial HTML without loading placeholders', async ({
  page,
}) => {
  const response = await page.request.get(MORTALITY_PATH, {
    headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36' },
  });
  expect(response.ok()).toBe(true);
  const html = await response.text();
  const document = html.split('</html>')[0]?.replaceAll('<!-- -->', '');
  expect(document).toContain(MORTALITY_NAME);
  expect(document).toContain('<table');
  expect(document).toContain('Table of area comparisons');
  expect(document).toContain('Search for an indicator');
  expect(document).toContain('Table of inequalities');
  expect(document).toContain('Data attributes');
  expect(document).not.toMatch(
    /Loading (indicator summary|indicator data|area comparisons|indicator comparisons|inequalities|background information)/,
  );
  expect(html).not.toContain('<!--$?-->');
  expect(html).not.toContain('Show all sections');
});

test('keeps Compare areas in view when changing to mobile and opening its shared link', async ({
  page,
}, testInfo) => {
  await page.getByRole('tab', { name: 'Compare areas', exact: true }).click();
  const panel = page.locator('#indicator-compare-areas');
  const heading = panel.getByRole('heading', { level: 2, name: 'Compare areas', exact: true });
  const selector = panel.getByRole('combobox', { name: 'Type of geography', exact: true });
  await expect(selector).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(heading).toBeInViewport();
  await expect(selector).toBeInViewport();
  await expect(selector).toHaveJSProperty('tagName', 'SELECT');
  for (const id of [
    'indicator-data',
    'indicator-compare-areas',
    'indicator-compare-indicators',
    'indicator-inequalities',
    'indicator-about',
  ]) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  await expect(
    page.locator('#indicator-data').getByRole('table', { name: /^Table:/ }),
  ).toBeVisible();
  await expect(
    page.locator('#indicator-compare-indicators').getByLabel('Search for an indicator'),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: /Table of inequalities/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Data attributes' })).toBeVisible();
  await page.reload();
  await expect(heading).toBeInViewport();
  await expect(selector).toBeInViewport();
  await expectNoAccessibilityViolations(page, testInfo);
  await page
    .locator('.govuk-tabs__list')
    .getByRole('link', { name: 'Compare indicators', exact: true })
    .click();
  await expect(page).toHaveURL(/#indicator-compare-indicators$/);
  await expect(
    page
      .locator('#indicator-compare-indicators')
      .getByRole('heading', { name: 'Compare indicators', exact: true }),
  ).toBeInViewport();
});

test('shows one indicator with its summary and five sections', async ({ page }, testInfo) => {
  await expect(page.getByRole('heading', { level: 1, name: MORTALITY_NAME })).toBeVisible();
  const summaryRow = (name: string) =>
    page
      .locator('.govuk-summary-list__row')
      .filter({ has: page.getByRole('term').filter({ hasText: name }) });
  await expect(summaryRow('Period covered')).toContainText('2015 to 2024');
  await expect(summaryRow('Update frequency')).toContainText('Annually');
  await expect(page.getByRole('tab')).toHaveText([
    'Indicator',
    'Compare areas',
    'Compare indicators',
    'Inequalities',
    'About this indicator',
  ]);
  await expect(page.getByRole('tab', { name: 'Indicator', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('table', { name: /^Table:/ })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('shows the definition on its own between the heading and the summary', async ({ page }) => {
  const heading = page.getByRole('heading', { level: 1, name: MORTALITY_NAME });
  const definition = page.getByText(/^Directly age-standardised mortality rate/);
  const summary = page.locator('.fphd-indicator-summary');
  await expect(definition).toBeVisible();
  await expect(summary.getByRole('term').filter({ hasText: /^Definition$/ })).toHaveCount(0);
  await expect(summary).not.toContainText('Directly age-standardised mortality rate');

  const boxes = async () => {
    const [headingBox, definitionBox, summaryBox] = await Promise.all(
      [heading, definition, summary].map((locator) => locator.boundingBox()),
    );
    if (!headingBox || !definitionBox || !summaryBox) throw new Error('A part is not on screen');
    expect(definitionBox.y).toBeGreaterThan(headingBox.y + headingBox.height);
    expect(summaryBox.y).toBeGreaterThan(definitionBox.y + definitionBox.height);
    return { headingWidth: headingBox.width, definitionWidth: definitionBox.width };
  };

  const desktop = await boxes();
  expect(desktop.definitionWidth).toBeLessThan(desktop.headingWidth * 0.7);
  await page.setViewportSize({ width: 375, height: 812 });
  const mobile = await boxes();
  expect(mobile.definitionWidth).toBeCloseTo(mobile.headingWidth, 0);
});

test('heads the Indicator tab chart once', async ({ page }) => {
  const panel = page.locator('#indicator-data');
  await expect(panel.getByRole('heading', { name: /^Chart:/ })).toHaveCount(1);
  await expect(
    panel.getByRole('heading', { level: 2, name: `Chart: ${MORTALITY_NAME}` }),
  ).toBeVisible();
});

test('moves focus to the chart heading from the skip link', async ({ page }) => {
  const panel = page.locator('#indicator-data');
  const url = page.url();
  await panel.getByRole('link', { name: 'Skip to indicator chart and table' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    panel.getByRole('heading', { level: 2, name: `Chart: ${MORTALITY_NAME}` }),
  ).toBeFocused();
  expect(page.url()).toBe(url);
});

test('answers an unknown indicator with the not-found page', async ({ page }) => {
  const response = await page.goto('/indicator/no-such-indicator');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveTitle(/^Page not found - /);
});

test('redirects a numeric indicator address to its slug and keeps the query', async ({ page }) => {
  const response = await page.request.get('/indicator/108?as=E08000003', { maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers().location).toBe(`${MORTALITY_PATH}?as=E08000003`);
});

test('keeps the active section in the URL and supports arrow keys', async ({ page }) => {
  await page.getByRole('tab', { name: 'Indicator', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Compare areas' })).toBeFocused();
  await expect(page).toHaveURL(/tab-indicator=areas/);
  await openIndicatorPage(page, `${MORTALITY_PATH}?tab-indicator=about`);
  await expect(page.getByRole('tab', { name: 'About this indicator' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

test('switches between loaded indicator sections without another data request', async ({
  page,
}, testInfo) => {
  const areas = page.getByRole('tab', { name: 'Compare areas', exact: true });
  const table = page.getByRole('table', { name: /Table of area comparisons/ });
  await expect(table).toHaveCount(0);
  const reads: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/indicator/') && request.url().includes('.data')) {
      reads.push(request.url());
    }
  });
  await areas.click();
  await expect(areas).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/tab-indicator=areas/);
  await expect(table).toBeVisible();
  await page.getByRole('tab', { name: 'About this indicator', exact: true }).click();
  await expect(page).toHaveURL(/tab-indicator=about/);
  await expect(page.getByRole('heading', { name: 'Data attributes' })).toBeVisible();
  expect(reads).toEqual([]);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('loads every indicator section without JavaScript and keeps comparison search in view', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  // A new context starts empty, so it takes the invitee's private beta access explicitly.
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const withoutJs = await context.newPage();
  try {
    await withoutJs.goto(MORTALITY_PATH);
    await expect(withoutJs.getByRole('status').filter({ hasText: /^Loading / })).toHaveCount(0);
    await expect(
      withoutJs.getByRole('link', { name: 'Show all sections', exact: true }),
    ).toHaveCount(0);
    await withoutJs.reload();
    for (const [label, anchor, content] of [
      [
        'Compare areas',
        'indicator-compare-areas',
        withoutJs.getByRole('table', { name: /Table of area comparisons/ }),
      ],
      [
        'Inequalities',
        'indicator-inequalities',
        withoutJs.getByRole('table', { name: /Table of inequalities/ }),
      ],
      [
        'About this indicator',
        'indicator-about',
        withoutJs.getByRole('heading', { name: 'Data attributes' }),
      ],
      [
        'Compare indicators',
        'indicator-compare-indicators',
        withoutJs.getByLabel('Search for an indicator'),
      ],
      ['Indicator', 'indicator-data', withoutJs.getByRole('table', { name: /^Table:/ })],
    ] as const) {
      await expect(content).toBeVisible();
      await withoutJs.getByRole('link', { name: label, exact: true }).click();
      await expect(withoutJs).toHaveURL(new RegExp(`#${anchor}$`));
      await expect(content).toBeVisible();
    }
    await withoutJs.getByRole('link', { name: 'Compare indicators', exact: true }).click();
    const compare = withoutJs.locator('#indicator-compare-indicators');
    await compare.getByLabel('Search for an indicator').fill('diabetes');
    await compare.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(withoutJs).toHaveURL(/find=diabetes.*#indicator-compare-indicators$/);
    await expect(withoutJs.getByLabel('Search for an indicator')).toBeInViewport();
    await expect(withoutJs.getByRole('link', { name: /Diabetes: QOF prevalence/ })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('uses the prototype’s narrow metadata and fixed sidebar across different tab widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openIndicatorPage(page, '/indicator/diabetes-qof-prevalence');
  for (const [tab, width] of [
    ['Indicator', 1020],
    ['Compare areas', 1380],
    ['Inequalities', null],
    ['About this indicator', 1020],
  ] as const) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    const panel = page.getByRole('tabpanel', { name: tab, exact: true });
    await expect(panel).not.toHaveAttribute('aria-busy', 'true');
    await expect(panel).toHaveCSS('border-top-width', '0px');
    const panelBorder = await panel.evaluate(
      (element) => getComputedStyle(element).borderBottomColor,
    );
    await expect(page.getByRole('tablist')).toHaveCSS('border-bottom-color', panelBorder);
    if (width === null) {
      const size = Math.round((await panel.boundingBox())?.width ?? 0);
      expect(size).toBeGreaterThanOrEqual(1020);
      expect(size).toBeLessThanOrEqual(1380);
    } else {
      await expect
        .poll(async () => Math.round((await panel.boundingBox())?.width ?? 0))
        .toBe(width);
    }
    if (tab !== 'About this indicator') {
      const sidebar = panel.locator('.govuk-grid-column-one-quarter');
      expect(Math.round((await sidebar.boundingBox())?.width ?? 0)).toBe(235);
    }
    if (tab === 'Compare areas') {
      // The lowest and highest quintiles have longer labels, which take two lines at this width.
      const area = panel
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: 'Quintile 3', exact: true }) })
        .first();
      expect(Math.round((await area.boundingBox())?.height ?? 0)).toBe(29);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  }

  await page.setViewportSize({ width: 2560, height: 1100 });
  await page.getByRole('tab', { name: 'Compare areas', exact: true }).click();
  const panel = page.getByRole('tabpanel', { name: 'Compare areas', exact: true });
  await expect(panel).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(async () => Math.round((await panel.boundingBox())?.width ?? 0)).toBe(2500);
  const table = panel.getByRole('table', { name: /Table of area comparisons/ });
  await expect(table).toHaveCSS('table-layout', 'fixed');
  await expect(table).toHaveCSS('font-size', '16px');
  await expect(table).toHaveCSS('line-height', '20px');
  await expect(table.getByRole('columnheader', { name: 'Value (%)' }).locator('span')).toHaveCSS(
    'font-weight',
    '400',
  );
  const benchmark = table
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'England (benchmark)', exact: true }) });
  await expect(benchmark).toHaveCSS('background-color', 'rgb(243, 242, 241)');
  expect(Math.round((await benchmark.boundingBox())?.height ?? 0)).toBe(29);
});

test('compares areas across a selected geography type and sorts the table', async ({ page }) => {
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  await expect(page.getByRole('combobox', { name: 'Type of geography' })).toHaveValue(
    'Local authorities',
  );
  const table = page.getByRole('table', { name: /Table of area comparisons/ });
  await expect(table.getByRole('rowheader', { name: 'England (benchmark)' })).toBeVisible();
  await expect.poll(() => table.getByRole('row').count()).toBeGreaterThan(20);
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('alphabetical');
  await expect(page).toHaveURL(/areaSort=alphabetical/);
  await page
    .getByRole('combobox', { name: 'Type of geography' })
    .selectOption('Statistical regions');
  await expect(page).toHaveURL(/areaType=Statistical\+regions/);
  await expect(table.getByRole('rowheader', { name: 'London' })).toBeVisible();
  await expect(table.locator('tbody').getByRole('rowheader')).toHaveCount(10);
  await expect(table.getByRole('rowheader', { name: 'Leeds', exact: true })).toHaveCount(0);
  await page
    .getByRole('tabpanel', { name: 'Compare areas' })
    .getByText('Download or share data', { exact: true })
    .click();
  const exported = await downloadFrom(
    page,
    "Download data for the areas you've chosen (CSV)",
    'link',
  );
  expect(exported.text).toContain('England (benchmark)');
  expect(exported.text).toContain('London');
  expect(exported.filename).toBe(
    'table-of-area-comparisons-under-75-mortality-rate-from-all-causes.csv',
  );
  expect(exported.text.startsWith('\uFEFF')).toBe(true);
  const lines = exported.text.replace(/^\uFEFF/, '').split('\r\n');
  expect(lines[0]).toBe(
    'Area,"Value (per 100,000)",Quintile,95% lower confidence interval,95% upper confidence interval',
  );
  expect(lines.slice(-3)).toEqual(['', '"Source: OHID, based on multiple sources"', '']);
});

test('colours areas by quintile when none can be compared with England', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(
    page,
    '/indicator/under-75-mortality-rate-from-cancer?tab-indicator=areas&areaType=Statistical+regions&areaColour=england',
  );
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  const colour = panel.getByRole('combobox', { name: 'Colour geographies by' });
  await expect(colour.getByRole('option')).toHaveText(['5 equal groups (quintiles)']);
  const table = panel.getByRole('table', { name: /Table of area comparisons/ });
  await expect(table.getByRole('columnheader', { name: 'Quintile', exact: true })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Compared with England' })).toHaveCount(0);
  await expect(table.getByRole('cell', { name: 'Quintile 1 (lowest)' }).first()).toBeVisible();
  await expect(table.locator('tbody').getByRole('cell', { name: /^Quintile \d/ })).toHaveCount(9);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('switches areas between the comparison with England and quintiles', async ({ page }) => {
  await openIndicatorPage(
    page,
    '/indicator/mortality-rate-for-deaths-involving-diabetes-all-ages?tab-indicator=areas&areaType=Statistical+regions',
  );
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  const colour = panel.getByRole('combobox', { name: 'Colour geographies by' });
  await expect(colour.getByRole('option')).toHaveText([
    'Compared with England',
    '5 equal groups (quintiles)',
  ]);
  const table = panel.getByRole('table', { name: /Table of area comparisons/ });
  const london = table
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'London', exact: true }) });
  const bar = london.locator('.fphd-comparison-bar rect').nth(1);
  const comparison = table.getByRole('columnheader', { name: 'Compared with England' });
  const quintile = table.getByRole('columnheader', { name: 'Quintile', exact: true });

  await expect(colour).toHaveValue('england');
  await expect(comparison).toBeVisible();
  await expect(bar).toHaveAttribute('fill', COMPARISON_FILL);

  await colour.selectOption('quintiles');
  await expect(page).toHaveURL(/areaColour=quintiles/);
  await expect(quintile).toBeVisible();
  await expect(comparison).toHaveCount(0);
  await expect(bar).toHaveAttribute('fill', QUINTILE_FILL);

  await colour.selectOption('england');
  await expect(page).toHaveURL(/areaColour=england/);
  await expect(comparison).toBeVisible();
  await expect(quintile).toHaveCount(0);
  await expect(bar).toHaveAttribute('fill', COMPARISON_FILL);
});

test('sorts hydrated area comparisons without Array.prototype.toSorted', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Array.prototype, 'toSorted', { value: undefined, configurable: true });
  });
  await openIndicatorPage(
    page,
    `${MORTALITY_PATH}?tab-indicator=areas&areaType=Statistical+regions`,
  );
  const table = page.getByRole('table', { name: /Table of area comparisons/ });
  await expect(table.getByRole('rowheader', { name: 'London', exact: true })).toBeVisible();
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('.data?')) requests.push(request.url());
  });
  // React Router replaces the URL before React commits the re-sorted table, so the checks below
  // poll the table until it shows the expected order rather than reading it once.
  const headers = table.locator('tbody').getByRole('rowheader');
  await expect(headers).toHaveCount(10);
  const areas = (await headers.allTextContents()).filter((name) => name !== 'England (benchmark)');
  await page.getByRole('combobox', { name: 'Sort by:', exact: true }).selectOption('alphabetical');
  await expect
    .poll(() => headers.allTextContents())
    .toEqual([
      'England (benchmark)',
      ...[...areas].sort((left, right) => left.localeCompare(right)),
    ]);
  const values = async () =>
    (await table.locator('tbody tr td:first-of-type').allTextContents())
      .slice(1)
      .map((value) => Number(value.replaceAll(',', '')));
  const ascending = (await values()).sort((left, right) => left - right);
  await page.getByRole('combobox', { name: 'Sort by:', exact: true }).selectOption('ascending');
  await expect(page).toHaveURL(/areaSort=ascending/);
  await expect.poll(values).toEqual(ascending);
  expect(requests).toEqual([]);
});

test('finds and highlights an area within the selected comparison geography', async ({
  page,
}, testInfo) => {
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  await panel.getByRole('searchbox', { name: 'Highlight local authorities' }).fill('Leeds');
  const checkbox = panel.getByRole('checkbox', { name: 'Leeds', exact: true });
  await expect(checkbox).toBeVisible();
  await expect(panel.getByText(/No geographies found/)).toHaveCount(0);
  await checkbox.click();
  await expect(checkbox).toBeChecked();
  const table = panel.getByRole('table', { name: /Table of area comparisons/ });
  await expect(
    table
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name: 'Leeds (highlighted)', exact: true }) }),
  ).toHaveClass(/fphd-highlighted-area/);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('adds one comparison indicator through search and clears it', async ({ page }) => {
  await page.getByRole('tab', { name: 'Compare indicators' }).click();
  const search = page.getByRole('combobox', { name: 'Search for an indicator' });
  await search.fill('smoking');
  const comparison = page.getByRole('option', { name: /smoking/i }).first();
  await expect(comparison).toBeVisible();
  const comparisonName = (await comparison.innerText()).trim();
  await comparison.click();
  await expect(page).toHaveURL(/compareWith=\d+(?:&|$)/);
  const table = page.getByRole('table', { name: /Table of indicator comparison/ });
  await expect(table.getByRole('rowheader', { name: 'England' })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: comparisonName })).toBeVisible();
  await page
    .getByRole('tabpanel', { name: 'Compare indicators' })
    .getByText('Download or share data', { exact: true })
    .click();
  const exported = await downloadFrom(
    page,
    "Download data for the areas you've chosen (CSV)",
    'link',
  );
  expect(exported.text).toContain(MORTALITY_NAME);
  expect(exported.text).toContain(comparisonName);
  await page.getByRole('link', { name: 'Clear search' }).click();
  await expect(page).not.toHaveURL(/compareWith=/);
  await expect(table).toHaveCount(0);
});

test('opens a comparison link directly and can return to the indicator tab', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(page, `${MORTALITY_PATH}?compareWith=241`);
  await expect(page.getByRole('tab', { name: 'Compare indicators' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('table', { name: /Table of indicator comparison/ })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await page.getByRole('tab', { name: 'Indicator', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Indicator', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page).toHaveURL(/compareWith=241/);
  await expectNoAccessibilityViolations(page, testInfo);
});

// DAC's App Gateway refuses a query string holding a long hyphenated name beside other
// parameters, so the page names the compared indicator by its number.
test('moves a comparison link that names an indicator by its slug to its number', async ({
  page,
}) => {
  await openIndicatorPage(
    page,
    `${MORTALITY_PATH}?tab-indicator=compare&compareWith=diabetes-qof-prevalence`,
  );

  await expect(page).toHaveURL(`${MORTALITY_PATH}?tab-indicator=compare&compareWith=241`);
  await expect(page.getByRole('table', { name: /Table of indicator comparison/ })).toBeVisible();
});

test('shows inequalities and methodology', async ({ page }) => {
  await page.getByRole('tab', { name: 'Inequalities' }).click();
  await expect(page.getByRole('heading', { name: 'Inequalities', exact: true })).toBeVisible();
  const table = page.getByRole('table', { name: /Table of inequalities/ });
  await expect(table.getByRole('rowheader', { name: 'England', exact: true })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'Benchmark', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'About this indicator' }).click();
  await expect(page.getByRole('heading', { name: 'Data attributes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Calculation' })).toBeVisible();
});

test("shows the numerator's disclosure control under it, not under Other notes and caveats", async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'About this indicator' }).click();
  const panel = page.getByRole('tabpanel', { name: 'About this indicator' });

  const numerator = panel
    .getByRole('heading', { name: 'Numerator', exact: true })
    .locator('xpath=following-sibling::dl[1]');
  await expect(numerator.getByText('Disclosure control', { exact: true })).toBeVisible();
  await expect(numerator).toContainText('For ICBs that are almost');
  await expect(panel.getByText('Disclosure control', { exact: true })).toHaveCount(1);
});

test('lists the caveats before the notes under Other notes and caveats', async ({ page }) => {
  await page.getByRole('tab', { name: 'About this indicator' }).click();
  const panel = page.getByRole('tabpanel', { name: 'About this indicator' });

  const notesAndCaveats = panel
    .getByRole('heading', { name: 'Other notes and caveats', exact: true })
    .locator('xpath=following-sibling::dl[1]');
  await expect(notesAndCaveats.locator('.govuk-summary-list__key')).toHaveText([
    'Caveats',
    'Notes',
  ]);
});

test("offers a rate's numerator as its Count, never a Numerator, on the page and in its download", async ({
  page,
}) => {
  const options = page
    .locator('.fphd-filter-card')
    .filter({ has: page.getByRole('button', { name: 'Table columns', exact: true }) });
  await options.getByRole('button', { name: 'Table columns', exact: true }).click();
  const count = options.getByRole('checkbox', { name: 'Count', exact: true });
  await expect(count).not.toBeChecked();
  await expect(options.getByRole('checkbox', { name: 'Numerator', exact: true })).toHaveCount(0);
  await expect(
    options.getByRole('checkbox', { name: '99.8% confidence intervals', exact: true }),
  ).not.toBeChecked();
  const table = page.getByRole('table', { name: /^Table:/ });
  await expect(table.getByRole('columnheader', { name: 'Count', exact: true })).toHaveCount(0);
  await count.check();
  await expect(table.getByRole('columnheader', { name: 'Count', exact: true })).toBeVisible();
  await expect(table.locator('tbody tr').first().getByRole('cell').nth(1)).toHaveText(
    /^\d{1,3}(,\d{3})*$/,
  );
  await page
    .getByRole('tabpanel', { name: 'Indicator', exact: true })
    .getByText('Download or share data', { exact: true })
    .click();
  const all = await downloadFrom(page, 'Download data for all areas (CSV)', 'link');
  const [header = [], ...rows] = parse(all.text) as string[][];
  expect(header.slice(4, 7)).toEqual(['Segment', 'Count', 'Denominator']);
  expect(header).not.toContain('Numerator');
  expect(rows.some((row) => /^\d+(\.\d+)?$/.test(row[5] ?? ''))).toBe(true);
  await page.getByRole('tab', { name: 'Inequalities' }).click();
  const inequalities = page.getByRole('table', { name: /Table of inequalities/ });
  await expect(
    inequalities.getByRole('columnheader', { name: 'Count', exact: true }),
  ).toBeVisible();
  await expect(
    inequalities.getByRole('columnheader', { name: 'Numerator', exact: true }),
  ).toHaveCount(0);
});

test('downloads the indicator table and complete data', async ({ page }) => {
  await page
    .getByRole('tabpanel', { name: 'Indicator', exact: true })
    .getByText('Download or share data', { exact: true })
    .click();
  const table = await downloadFrom(page, "Download data for the areas you've chosen (CSV)", 'link');
  expect(table.filename).toContain('.csv');
  expect(table.text).toContain('England calculated value');
  const all = await downloadFrom(page, 'Download data for all areas (CSV)', 'link');
  expect(all.filename).toContain('.csv');
  expect(all.text).toContain(MORTALITY_NAME);
  expect(all.text).toContain('London');
  expect(all.text.split('\n')[0]).toContain('Indicator,Area,Area type,Period');
  expect(all.text).toContain(',England,England,');
  const metadata = await downloadFrom(page, 'Download metadata about this indicator (TXT)', 'link');
  expect(metadata.filename).toMatch(/metadata\.txt$/);
  expect(metadata.text).toContain(MORTALITY_NAME);
  expect(metadata.text).toContain('Numerator definition:');
  expect(metadata.text).toContain('Numerator disclosure control: For ICBs');
});

test('ticks every local authority in a statistical region and lists highlights above England', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  const northEast = panel.getByRole('checkbox', {
    name: /^North East: all \d+ upper tier local authorities$/,
  });
  const size = Number((await northEast.getAttribute('aria-label'))?.match(/all (\d+)/)?.[1]);
  expect(size).toBeGreaterThan(1);
  await northEast.check();
  await expect(northEast).toBeChecked();
  const table = panel.getByRole('table', { name: /Table of area comparisons/ });
  const headers = table.locator('tbody').getByRole('rowheader');
  await expect(headers.nth(size)).toHaveText('England (benchmark)');
  const highlighted = (await headers.allTextContents()).slice(0, size);
  expect(highlighted.every((name) => name.endsWith('(highlighted)'))).toBe(true);
  await expect.poll(() => new URL(page.url()).searchParams.getAll('highlight').length).toBe(size);
  await panel.getByRole('checkbox', { name: 'Hartlepool', exact: true }).uncheck();
  await expect(northEast).not.toBeChecked();
  expect(await northEast.evaluate((input: HTMLInputElement) => input.indeterminate)).toBe(true);
  await northEast.check();
  await expect.poll(() => new URL(page.url()).searchParams.getAll('highlight').length).toBe(size);
  await northEast.uncheck();
  await expect(headers.first()).toHaveText('England (benchmark)');
});

test('shows the highlighted areas next to Showing, removes one from its chip and clears them all', async ({
  page,
}, testInfo) => {
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  const chips = panel.locator('.fphd-indicator-showing .fphd-filter-chip');
  await expect(chips).toHaveText(['Local authorities']);
  const northEast = panel.getByRole('checkbox', {
    name: /^North East: all \d+ upper tier local authorities$/,
  });
  const size = Number((await northEast.getAttribute('aria-label'))?.match(/all (\d+)/)?.[1]);
  await northEast.check();
  await expect(chips).toHaveCount(size + 1);
  await expect(chips.first()).toHaveText('Local authorities');
  await expect(chips.filter({ hasText: /Hartlepool$/ })).toHaveCount(1);
  await expectNoAccessibilityViolations(page, testInfo);
  await panel.getByRole('link', { name: 'Remove Hartlepool filter', exact: true }).click();
  await expect(chips).toHaveCount(size);
  await expect(chips.filter({ hasText: /Hartlepool$/ })).toHaveCount(0);
  // The chip's remove link is removed along with it, so focus moves to what the tab still shows.
  await expect(panel.locator('#indicator-compare-areas-showing')).toBeFocused();
  await expect(panel.getByRole('checkbox', { name: 'Hartlepool', exact: true })).not.toBeChecked();
  await expect(northEast).not.toBeChecked();
  await expect(
    panel
      .getByRole('table', { name: /Table of area comparisons/ })
      .getByRole('rowheader', { name: 'Hartlepool', exact: true }),
  ).toBeVisible();
  await panel.getByRole('link', { name: 'Clear all', exact: true }).click();
  await expect(chips).toHaveText(['Local authorities']);
  await expect(panel.getByRole('link', { name: 'Clear all', exact: true })).toHaveCount(0);
  await expect(panel.locator('#indicator-compare-areas-showing')).toBeFocused();
  await expect(
    panel
      .getByRole('table', { name: /Table of area comparisons/ })
      .locator('tbody')
      .getByRole('rowheader')
      .first(),
  ).toHaveText('England (benchmark)');
});

test('removes an area highlighted through its region from its chip without JavaScript', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
  });
  const withoutJs = await context.newPage();
  try {
    await withoutJs.goto(
      `${MORTALITY_PATH}?render=complete&tab-indicator=areas#indicator-compare-areas`,
    );
    await withoutJs
      .getByRole('checkbox', { name: /^North East: all \d+ upper tier local authorities$/ })
      .check();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    await expect(withoutJs).toHaveURL(/highlightRegion=E12000001/);
    const chips = withoutJs.locator(
      '#indicator-compare-areas .fphd-indicator-showing .fphd-filter-chip',
    );
    await expect(chips.filter({ hasText: /Hartlepool$/ })).toHaveCount(1);
    const count = await chips.count();
    await withoutJs.getByRole('link', { name: 'Remove Hartlepool filter', exact: true }).click();
    await expect(chips).toHaveCount(count - 1);
    await expect(chips.filter({ hasText: /Hartlepool$/ })).toHaveCount(0);
    // The chip's remove link is removed along with it, so its fragment moves focus to what the tab
    // still shows.
    const showing = withoutJs.locator('#indicator-compare-areas-showing');
    await expect(showing).toBeFocused();
    await expect(
      withoutJs.getByRole('checkbox', { name: 'Hartlepool', exact: true }),
    ).not.toBeChecked();
    await withoutJs.getByRole('link', { name: 'Clear all', exact: true }).click();
    await expect(withoutJs.getByRole('link', { name: 'Clear all', exact: true })).toHaveCount(0);
    await expect(showing).toBeFocused();
  } finally {
    await context.close();
  }
});

test('moves focus to what the Indicator tab shows when a chip is removed', async ({ page }) => {
  await openIndicatorPage(page, `${MORTALITY_PATH}?as=E08000003&as=E08000001&cmp-108=england`);
  const showing = page.locator('#indicator-data-showing');

  await page.getByRole('link', { name: 'Remove Manchester filter', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Remove Manchester filter' })).toHaveCount(0);
  await expect(showing).toBeFocused();
  await page.getByRole('link', { name: 'Remove England filter', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Remove England filter' })).toHaveCount(0);
  await expect(showing).toBeFocused();
});

// A link that named the tab only by its fragment must stay on that tab once a chip is removed,
// as the remove link's fragment names the chips rather than the tab.
test('stays on a comparison tab opened by its fragment when a chip is removed', async ({
  page,
}) => {
  await openIndicatorPage(page, `${MORTALITY_PATH}?highlight=E06000001#indicator-compare-areas`);
  const tab = page.getByRole('tab', { name: 'Compare areas' });
  await expect(tab).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('link', { name: 'Remove Hartlepool filter', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Remove Hartlepool filter' })).toHaveCount(0);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#indicator-compare-areas-showing')).toBeFocused();

  await openIndicatorPage(
    page,
    `${MORTALITY_PATH}?compareWith=241&highlight=E10000032#indicator-compare-indicators`,
  );
  const remove = page
    .locator('#indicator-compare-indicators')
    .getByRole('link', { name: 'Remove West Sussex filter', exact: true });
  await expect(remove).toHaveAttribute('href', /[?&]tab-indicator=compare[&#]/);
});

test('moves focus to what each tab shows when a chip is removed without JavaScript', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
  });
  const withoutJs = await context.newPage();
  try {
    await withoutJs.goto(`${MORTALITY_PATH}?as=E08000003&as=E08000001&cmp-108=england`);
    const showing = withoutJs.locator('#indicator-data-showing');
    await withoutJs.getByRole('link', { name: 'Remove Manchester filter', exact: true }).click();
    await expect(withoutJs.getByRole('link', { name: 'Remove Manchester filter' })).toHaveCount(0);
    await expect(showing).toBeFocused();
    await withoutJs.getByRole('link', { name: 'Remove England filter', exact: true }).click();
    await expect(withoutJs.getByRole('link', { name: 'Remove England filter' })).toHaveCount(0);
    await expect(showing).toBeFocused();

    await withoutJs.goto(
      `${MORTALITY_PATH}?tab-indicator=compare&compareWith=241&highlight=E10000032`,
    );
    const compare = withoutJs.locator('#indicator-compare-indicators');
    await compare.getByRole('link', { name: 'Remove West Sussex filter', exact: true }).click();
    await expect(compare.getByRole('link', { name: 'Remove West Sussex filter' })).toHaveCount(0);
    await expect(compare.locator('#indicator-compare-indicators-showing')).toBeFocused();
  } finally {
    await context.close();
  }
});

test('clears every area and benchmark from the Indicator tab at once', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(page, `${MORTALITY_PATH}?as=E08000003&as=E08000001&cmp-108=england`);
  const showing = page.locator('#indicator-data-showing');
  await expect(showing.getByRole('link', { name: /^Remove .* filter$/ })).toHaveCount(3);
  await expectNoAccessibilityViolations(page, testInfo);
  await showing.getByRole('link', { name: 'Clear all', exact: true }).click();
  await expect(showing.getByRole('link', { name: /^Remove .* filter$/ })).toHaveCount(0);
  await expect(showing.locator('.fphd-filter-chip span').first()).toHaveText('England');
  await expect(showing.getByRole('link', { name: 'Clear all', exact: true })).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&](as|als|cmp-108)=/);
  await expect(showing).toBeFocused();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('clears every highlighted area from the Compare indicators tab at once', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(
    page,
    `${MORTALITY_PATH}?compareWith=241&highlight=E10000032&highlight=E06000001#indicator-compare-indicators`,
  );
  const panel = page.locator('#indicator-compare-indicators');
  const showing = panel.locator('#indicator-compare-indicators-showing');
  await expect(showing.getByRole('link', { name: /^Remove .* filter$/ })).toHaveCount(2);
  await expectNoAccessibilityViolations(page, testInfo);
  await showing.getByRole('link', { name: 'Clear all', exact: true }).click();
  await expect(showing.locator('.fphd-filter-chip span')).toHaveText(['England']);
  await expect(showing.getByRole('link', { name: 'Clear all', exact: true })).toHaveCount(0);
  await expect(page).not.toHaveURL(/highlight=/);
  await expect(page.getByRole('tab', { name: 'Compare indicators' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(showing).toBeFocused();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('clears the Indicator, Compare indicators and topic Data tabs at once without JavaScript', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
  });
  const withoutJs = await context.newPage();
  try {
    await withoutJs.goto(`${MORTALITY_PATH}?as=E08000003&as=E08000001&cmp-108=england`);
    const showing = withoutJs.locator('#indicator-data-showing');
    await showing.getByRole('link', { name: 'Clear all', exact: true }).click();
    await expect(showing.getByRole('link', { name: /^Remove .* filter$/ })).toHaveCount(0);
    await expect(showing).toBeFocused();

    await withoutJs.goto(
      `${MORTALITY_PATH}?tab-indicator=compare&compareWith=241&highlight=E10000032&highlight=E06000001`,
    );
    const compare = withoutJs.locator('#indicator-compare-indicators-showing');
    await compare.getByRole('link', { name: 'Clear all', exact: true }).click();
    await expect(compare.locator('.fphd-filter-chip span')).toHaveText(['England']);
    await expect(compare).toBeFocused();

    await withoutJs.goto('/topics/diabetes?tab-topic=data&geo=NHS+regions&ga=E10000032');
    const topic = withoutJs.locator('#topic-data-showing');
    await topic.getByRole('link', { name: 'Clear all', exact: true }).click();
    await expect(topic.locator('.fphd-filter-chip span')).toHaveText(['England']);
    await expect(topic).toBeFocused();
    await expect(withoutJs.locator('#topic-data')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('adds and removes regional and individual highlights without JavaScript', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
  });
  const withoutJs = await context.newPage();
  try {
    await withoutJs.goto(
      `${MORTALITY_PATH}?render=complete&tab-indicator=areas#indicator-compare-areas`,
    );
    const region = withoutJs.getByRole('checkbox', {
      name: /^North East: all \d+ upper tier local authorities$/,
    });
    await region.check();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    await expect(withoutJs).toHaveURL(/highlightRegion=E12000001/);
    const headers = withoutJs
      .getByRole('table', { name: /Table of area comparisons/ })
      .locator('tbody')
      .getByRole('rowheader');
    await expect(headers.first()).toHaveText(/\(highlighted\)$/);
    const highlighted = await headers.filter({ hasText: /\(highlighted\)$/ }).allTextContents();
    const remaining = highlighted.filter((name) => name !== 'Hartlepool (highlighted)');
    expect(remaining.length).toBeGreaterThan(0);
    await expect(
      withoutJs.getByRole('checkbox', { name: 'Hartlepool', exact: true }),
    ).toBeChecked();
    await withoutJs.getByRole('checkbox', { name: 'Hartlepool', exact: true }).uncheck();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    await expect(
      withoutJs.getByRole('checkbox', { name: 'Hartlepool', exact: true }),
    ).not.toBeChecked();
    await expect(headers.filter({ hasText: /^Hartlepool$/ })).toHaveCount(1);
    await expect(headers.filter({ hasText: /\(highlighted\)$/ })).toHaveText(remaining);
    await region.check();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    await expect(
      withoutJs.getByRole('checkbox', { name: 'Hartlepool', exact: true }),
    ).toBeChecked();
    await region.uncheck();
    await withoutJs.getByRole('checkbox', { name: 'Hartlepool', exact: true }).uncheck();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    await expect(headers.filter({ hasText: /^Hartlepool$/ })).toHaveCount(1);
    await expect(headers.filter({ hasText: /\(highlighted\)$/ })).toHaveText(remaining);
    await region.check();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    await region.uncheck();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    await expect(headers.first()).toHaveText('England (benchmark)');
    await expect(
      withoutJs.getByRole('checkbox', { name: 'Hartlepool', exact: true }),
    ).not.toBeChecked();
  } finally {
    await context.close();
  }
});

test('lists a highlighted council with only its statistical neighbours when its box is ticked', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  await panel
    .getByRole('checkbox', { name: /^North East: all \d+ upper tier local authorities$/ })
    .check();
  const neighbours = panel.getByRole('group', { name: 'Show statistical neighbours' });
  await expect(neighbours.getByRole('checkbox')).toHaveCount(3);
  await neighbours.getByRole('button', { name: /^Show \d+ more areas$/ }).click();
  await neighbours.getByRole('checkbox', { name: 'Statistical neighbours for Hartlepool' }).check();
  await expect
    .poll(() => new URL(page.url()).searchParams.getAll('neighbours'))
    .toEqual(['E06000001']);
  const headers = panel
    .getByRole('table', { name: /Table of area comparisons/ })
    .locator('tbody')
    .getByRole('rowheader');
  await expect(headers.filter({ hasText: /^Halton$/ })).toHaveCount(1);
  await expect(headers.filter({ hasText: /^Newham$/ })).toHaveCount(0);
  expect(await headers.count()).toBeLessThanOrEqual(17);
  await neighbours.getByRole('button', { name: 'Show fewer areas' }).click();
  await expect(
    neighbours.getByRole('checkbox', { name: 'Statistical neighbours for Hartlepool' }),
  ).not.toBeVisible();
  await expect(neighbours.getByRole('button', { name: /^Show \d+ more areas$/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(headers.filter({ hasText: /^Halton$/ })).toHaveCount(1);
  await panel.getByRole('checkbox', { name: /^North East: all/ }).uncheck();
  await expect.poll(() => new URL(page.url()).searchParams.getAll('neighbours')).toEqual([]);
  await expect(headers.filter({ hasText: /^Newham$/ })).toHaveCount(1);
});

test('shows a council’s statistical neighbours from its checkbox without JavaScript', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
  });
  const withoutJs = await context.newPage();
  try {
    await withoutJs.goto(
      `${MORTALITY_PATH}?render=complete&tab-indicator=areas&highlight=E06000001#indicator-compare-areas`,
    );
    await withoutJs
      .getByRole('checkbox', { name: 'Statistical neighbours for Hartlepool' })
      .check();
    await withoutJs.getByRole('button', { name: 'Show neighbours' }).click();
    await expect(withoutJs).toHaveURL(/neighbours=E06000001/);
    await withoutJs.getByRole('button', { name: 'Show neighbours' }).click();
    expect(new URL(withoutJs.url()).searchParams.getAll('neighbours')).toEqual(['E06000001']);
    await withoutJs.getByLabel('Sort by:', { exact: true }).selectOption('alphabetical');
    await withoutJs.getByRole('button', { name: 'Sort', exact: true }).click();
    expect(new URL(withoutJs.url()).searchParams.getAll('highlight')).toEqual(['E06000001']);
    expect(new URL(withoutJs.url()).searchParams.getAll('neighbours')).toEqual(['E06000001']);
    const headers = withoutJs
      .getByRole('table', { name: /Table of area comparisons/ })
      .locator('tbody')
      .getByRole('rowheader');
    await expect(headers.first()).toHaveText('Hartlepool (highlighted)');
    await expect(headers.filter({ hasText: /^Halton$/ })).toHaveCount(1);
    await expect(headers.filter({ hasText: /^Newham$/ })).toHaveCount(0);
    await withoutJs.getByRole('checkbox', { name: 'County Durham', exact: true }).check();
    await withoutJs.getByRole('button', { name: 'Apply highlights' }).click();
    expect(new URL(withoutJs.url()).searchParams.getAll('neighbours')).toEqual(['E06000001']);
    await expect(headers.filter({ hasText: /^Newham$/ })).toHaveCount(0);
    await withoutJs.getByRole('button', { name: 'Change geography type' }).click();
    expect(new URL(withoutJs.url()).searchParams.getAll('neighbours')).toEqual(['E06000001']);
    await withoutJs.getByRole('button', { name: 'Sort', exact: true }).click();
    expect(new URL(withoutJs.url()).searchParams.getAll('neighbours')).toEqual([]);
  } finally {
    await context.close();
  }
});

test('selects only the visible search matches in a region', async ({ page }) => {
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  await expect(panel.getByRole('checkbox', { name: /^North East: all/ })).toBeVisible();
  await panel.getByRole('searchbox', { name: 'Highlight local authorities' }).fill('Hartlepool');
  await panel
    .getByRole('checkbox', { name: 'North East: all 1 upper tier local authorities' })
    .check();
  await expect
    .poll(() => new URL(page.url()).searchParams.getAll('highlight'))
    .toEqual(['E06000001']);
});

test('lists only the area types with data and says other area types have none, also while searching', async ({
  page,
}) => {
  const geographies = filterCard(page, 'Geographies').first();
  await expect(
    geographies.getByRole('checkbox', { name: /^All Statistical regions/ }),
  ).toBeVisible();
  await expect(geographies.getByRole('checkbox', { name: /NHS regions/ })).toHaveCount(0);
  await expect(geographies.getByText('Data unavailable for other area types')).toBeVisible();

  await geographies.getByRole('searchbox', { name: 'Search for a geography' }).fill('Leeds');
  await expect(
    geographies.getByRole('checkbox', { name: 'Leeds', exact: true }).first(),
  ).toBeVisible();
  await expect(geographies.getByText('Data unavailable for other area types')).toBeVisible();
});

test('says nothing about other area types when the indicator has data for each of them', async ({
  page,
}) => {
  await openIndicatorPage(page, '/indicator/mortality-rate-for-deaths-involving-diabetes-all-ages');

  const geographies = filterCard(page, 'Geographies').first();
  await expect(geographies.getByRole('checkbox', { name: /^All NHS regions/ })).toBeVisible();
  await expect(geographies.getByText('Data unavailable for other area types')).toHaveCount(0);
});

// DAC's App Gateway refuses a query string holding a long hyphenated name beside other
// parameters, so the page's lookups name the indicator by its number.
test("names an indicator with a long slug by its number in the page's lookups", async ({
  page,
}) => {
  const lookups: URL[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/geographies' || url.pathname === '/compare-areas') lookups.push(url);
  });
  await openIndicatorPage(
    page,
    '/indicator/the-percentage-of-people-resident-in-the-area-living-in-each-national-deprivation-quintile',
  );

  await filterCard(page, 'Geographies')
    .first()
    .getByRole('searchbox', { name: 'Search for a geography' })
    .fill('Leeds');
  await expect(page.getByRole('checkbox', { name: 'Leeds', exact: true }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  await expect(
    page
      .getByRole('tabpanel', { name: 'Compare areas' })
      .getByRole('checkbox', { name: /^North East: all/ }),
  ).toBeVisible();

  expect(lookups.map(({ pathname }) => pathname)).toEqual(
    expect.arrayContaining(['/geographies', '/compare-areas']),
  );
  for (const lookup of lookups) {
    if (lookup.searchParams.has('indicator')) {
      expect(lookup.searchParams.get('indicator')).toBe('90851');
    }
  }
  expect(
    lookups.filter(({ searchParams }) => searchParams.has('indicator')).length,
  ).toBeGreaterThan(1);
});

test('retries unavailable comparison details when the user asks', async ({ page }) => {
  let failed = false;
  await page.route('**/compare-areas?*', async (route) => {
    if (!failed) {
      failed = true;
      await route.fulfill({ status: 503 });
    } else {
      await route.continue();
    }
  });
  await page.getByRole('tab', { name: 'Compare areas' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
  await expect(
    panel.getByText(/Regions or statistical neighbours could not be loaded/),
  ).toBeVisible();
  await panel.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(panel.getByRole('checkbox', { name: /^North East: all/ })).toBeVisible();
  await expect(panel.getByText(/could not be loaded/)).toHaveCount(0);
});

test('keeps the neighbours error visible when highlights change until missing neighbours load', async ({
  page,
}) => {
  const pending = Promise.withResolvers<void>();
  let failed = false;
  await page.route('**/compare-areas?*', async (route) => {
    if (!new URL(route.request().url()).searchParams.has('areaCode')) {
      await route.continue();
    } else if (!failed) {
      failed = true;
      await route.fulfill({ status: 503 });
    } else {
      await pending.promise;
      await route.continue();
    }
  });
  try {
    await page.getByRole('tab', { name: 'Compare areas' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Compare areas' });
    await expect(panel.getByRole('checkbox', { name: /^North East: all/ })).toBeVisible();
    await panel.getByRole('checkbox', { name: 'Hartlepool', exact: true }).check();
    const banner = panel.getByText(/Regions or statistical neighbours could not be loaded/);
    await expect(banner).toBeVisible();
    const request = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        url.pathname === '/compare-areas' &&
        url.searchParams.getAll('areaCode').includes('E06000047')
      );
    });
    await panel.getByRole('checkbox', { name: 'County Durham', exact: true }).check();
    await request;
    await expect(banner).toBeVisible();
    pending.resolve();
    await expect(
      panel.getByRole('checkbox', { name: 'Statistical neighbours for Hartlepool' }),
    ).toBeVisible();
    await expect(
      panel.getByRole('checkbox', { name: 'Statistical neighbours for County Durham' }),
    ).toBeVisible();
    await expect(banner).toHaveCount(0);
  } finally {
    pending.resolve();
  }
});

test('serves an indicator without an update frequency on its page and in downloads', async ({
  page,
}) => {
  const name = 'Emergency admissions for gastroenteritis (0 to 4 years)';
  await openIndicatorPage(page, '/indicator/emergency-admissions-for-gastroenteritis-0-to-4-years');
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
  await expect(page.getByRole('term').filter({ hasText: /^Update frequency$/ })).toHaveCount(0);
  await expect(page.getByRole('table', { name: /^Table:/ })).toContainText('England');

  await page
    .getByRole('tabpanel', { name: 'Indicator', exact: true })
    .getByText('Download or share data', { exact: true })
    .click();
  const table = await downloadFrom(page, "Download data for the areas you've chosen (CSV)", 'link');
  expect(table.filename).toMatch(/\.csv$/);
  expect(table.text).toContain('England calculated value');
  const all = await downloadFrom(page, 'Download data for all areas (CSV)', 'link');
  expect(all.filename).toMatch(/\.csv$/);
  expect(all.text).toContain(name);
  expect(all.text).toContain(',England,England,');
  const metadata = await downloadFrom(page, 'Download metadata about this indicator (TXT)', 'link');
  expect(metadata.filename).toBe('94194-metadata.txt');
  expect(metadata.text).toContain(`Indicator: ${name}`);
  expect(metadata.text).toContain('Definition: Crude rate of emergency admissions');
  expect(metadata.text).not.toContain('Update frequency:');
  expect(metadata.text).toContain('Time periods: Financial years (1 April to 31 March)');

  await page.getByRole('tab', { name: 'About this indicator' }).click();
  await expect(page.getByRole('heading', { name: 'Data attributes', exact: true })).toBeVisible();
  await expect(page.getByRole('term').filter({ hasText: /^Frequency$/ })).toHaveCount(0);
  await expect(page.getByRole('term').filter({ hasText: /^Polarity$/ })).toBeVisible();
  await expect(answerTo(page, 'Time periods')).toHaveText('Financial years (1 April to 31 March)');
  await expect(page.getByRole('term').filter({ hasText: /^Rolling time periods$/ })).toHaveCount(0);
  expect(metadata.text).not.toContain('Rolling time periods:');
});

// Under 75 mortality is seeded with 3-year periods that start a year apart, beside its single years.
test('says when the time periods roll, on the page and in the metadata download', async ({
  page,
}) => {
  await openIndicatorPage(page, MORTALITY_PATH);
  await page
    .getByRole('tabpanel', { name: 'Indicator', exact: true })
    .getByText('Download or share data', { exact: true })
    .click();
  const metadata = await downloadFrom(page, 'Download metadata about this indicator (TXT)', 'link');
  expect(metadata.text).toContain('Rolling time periods: Years');

  await page.getByRole('tab', { name: 'About this indicator' }).click();
  await expect(answerTo(page, 'Time periods')).toHaveText(
    '3-year Calendar years (1 January to 31 December), Calendar years (1 January to 31 December)',
  );
  await expect(answerTo(page, 'Rolling time periods')).toHaveText('Years');
  await expect(page.getByRole('term').filter({ hasText: /^Cumulative values$/ })).toHaveCount(0);
});

// Gastroenteritis is seeded with 0-4 yrs and the bands in it, <1 yr, 1 yr and 2-4 yrs, each with
// the same periods.
test('headlines the whole age group over the bands in it', async ({ page }) => {
  await openIndicatorPage(page, '/indicator/emergency-admissions-for-gastroenteritis-0-to-4-years');
  await expect(
    page.getByRole('table', { name: /^Table:.*, England , 0-4 yrs , table with/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('table', { name: /^Table:.*, (<1 yr|1 yr|2-4 yrs) , table with/ }),
  ).toHaveCount(0);
});

// Fingertips works out a recent trend only from rows with a count and denominator. Smoking
// prevalence is seeded with values and 95% limits but neither, as Fingertips publishes indicator
// 94184, and gastroenteritis with counts whose latest five years show no significant trend.
// Resident population is a count, a value type Fingertips calculates no trend for.
for (const [path, trend] of [
  [
    '/indicator/smoking-prevalence-in-adults-aged-18-and-over-current-smokers-aps',
    /^Trend unavailable\s*\(not enough data points\)$/,
  ],
  ['/indicator/emergency-admissions-for-gastroenteritis-0-to-4-years', /^No significant change$/],
  [
    '/indicator/resident-population',
    /^Trend unavailable\s*\(not calculated for this value type\)$/,
  ],
] as const)
  test(`follows Fingertips' recent trend on ${path}`, async ({ page }) => {
    await openIndicatorPage(page, path);
    await expect(answerTo(page, 'Trend (last 5 periods)')).toHaveText(trend);
  });

// Air pollution is seeded with values for areas but none for England.
const NO_ENGLAND_PATH =
  '/indicator/air-pollution-estimated-fraction-of-mortality-attributable-to-particulate-air-pollution';

test('opens an indicator with no England value on its statistical regions, with data and a download that has rows', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(page, NO_ENGLAND_PATH);
  const panel = page.getByRole('tabpanel', { name: 'Indicator', exact: true });
  const showing = panel.locator('.fphd-indicator-showing');
  await expect(showing).toContainText('Statistical regions');
  await expect(showing).not.toContainText('England');
  await expect(showing.getByRole('link')).toHaveCount(0);
  await expect(panel.getByText('No data matches the selected options.')).toHaveCount(0);
  await expect(panel.getByRole('table', { name: /^Table:/ })).toContainText('North East');
  await expect(panel.getByRole('checkbox', { name: 'England', exact: true })).toHaveCount(0);

  await expect(answerTo(page, 'Period covered')).toHaveText('2018 to 2024');
  await expect(answerTo(page, 'Trend (last 5 periods)')).toHaveText(
    /^Trend unavailable\s*\(no England figure\)$/,
  );

  await panel.getByText('Download or share data', { exact: true }).click();
  const table = await downloadFrom(page, "Download data for the areas you've chosen (CSV)", 'link');
  const rows = parse(table.text) as string[][];
  expect(rows[0]).toContain('North East calculated value (%)');
  expect(rows.length).toBeGreaterThan(1);

  await page.getByRole('tab', { name: 'Inequalities' }).click();
  await expect(
    page.getByRole('tabpanel', { name: 'Inequalities' }).locator('.fphd-indicator-showing'),
  ).not.toContainText('England');
  await expectNoAccessibilityViolations(page, testInfo);
});

test('shows a picked area of an indicator with no England value without ticking England', async ({
  page,
}) => {
  await openIndicatorPage(page, `${NO_ENGLAND_PATH}?geo-level=Upper-tier%20local%20authorities`);
  const geographies = page.locator('#indicator-data').locator('.fphd-filter-card', {
    has: page.getByRole('button', { name: 'Geographies', exact: true, includeHidden: true }),
  });
  await geographies.getByRole('checkbox', { name: 'Manchester', exact: true }).check();
  await expect(page).toHaveURL((url) => url.searchParams.get('as') === 'E08000003');
  expect(new URL(page.url()).searchParams.getAll('cmp-93861')).toEqual([]);
  const table = page.locator('#indicator-table').getByRole('table', { name: /^Table:/ });
  await expect(table.getByRole('columnheader', { name: 'Manchester', exact: true })).toBeVisible();
  await expect(answerTo(page, 'Period covered')).toHaveText('2018 to 2024');
  await expect(answerTo(page, 'Trend (last 5 periods)')).toHaveText(
    /^Trend unavailable\s*\(no England figure\)$/,
  );
});

test('moves focus to the no-data message from the skip link when there is nothing to chart', async ({
  page,
}) => {
  // An area code the service doesn't know, as in an old shared link, leaves nothing to chart.
  await openIndicatorPage(page, `${NO_ENGLAND_PATH}?as=E06999999`);
  const panel = page.locator('#indicator-data');
  await panel.getByRole('link', { name: 'Skip to indicator chart and table' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    panel.getByText('This indicator has no England-level figure. Choose areas to see data.'),
  ).toBeFocused();
});

test('opens an indicator with no England value on its statistical regions without JavaScript', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
  });
  const withoutJs = await context.newPage();
  try {
    await withoutJs.goto(NO_ENGLAND_PATH);
    await expect(
      withoutJs.locator('#indicator-table').getByRole('table', { name: /^Table:/ }),
    ).toContainText('North East');
    const csv = await withoutJs.request.get(`${NO_ENGLAND_PATH}/table.csv`);
    expect(csv.ok()).toBe(true);
    const rows = parse(await csv.text()) as string[][];
    expect(rows[0]).toContain('North East calculated value (%)');
    expect(rows.length).toBeGreaterThan(1);
  } finally {
    await context.close();
  }
});

test("shows Pholio's own wording of the update frequency on its page and in downloads", async ({
  page,
}) => {
  const wording =
    'Annual measurements during academic year. Data published in the final quarter of the calendar year.';
  await openIndicatorPage(
    page,
    '/indicator/reception-prevalence-of-obesity-including-severe-obesity-5-years-data-combined',
  );
  await expect(
    page.locator('.govuk-summary-list__row').filter({
      has: page.getByRole('term').filter({ hasText: /^Update frequency$/ }),
    }),
  ).toContainText(wording);

  await page
    .getByRole('tabpanel', { name: 'Indicator', exact: true })
    .getByText('Download or share data', { exact: true })
    .click();
  const metadata = await downloadFrom(page, 'Download metadata about this indicator (TXT)', 'link');
  expect(metadata.text).toContain(`Update frequency: ${wording}`);

  await page.getByRole('tab', { name: 'About this indicator' }).click();
  await expect(
    page
      .getByRole('term')
      .filter({ hasText: /^Frequency$/ })
      .locator('xpath=following-sibling::*[1]'),
  ).toHaveText(wording);
});

test('plots trends, area comparisons, inequalities and paired indicators', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openIndicatorPage(page, '/indicator/diabetes-qof-prevalence');
  const trend = page.getByRole('region', { name: 'Diabetes: QOF prevalence trend chart' });
  await expect(trend.getByRole('application').locator('.recharts-line-curve')).toBeVisible();
  await expect(trend.getByText('View chart data as a table', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Diabetes: QOF prevalence trends over time' }),
  ).toContainText('7.9%');
  await page.getByRole('tab', { name: 'Compare areas', exact: true }).click();
  const table = page.getByRole('table', { name: /Table of area comparisons/ });
  const slough = table
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'Slough', exact: true }) });
  const bar = slough.locator('.fphd-comparison-bar rect').nth(1);
  await expect(bar).toHaveAttribute('fill', QUINTILE_FILL);
  expect(Number(await bar.getAttribute('width'))).toBeGreaterThan(70);
  expect(Number(await bar.getAttribute('width'))).toBeLessThan(80);
  const chart = page.getByRole('region', { name: /^Compare areas: Diabetes: QOF prevalence/ });
  await expect(
    chart.getByRole('application').locator('.recharts-bar-rectangle').first(),
  ).toBeVisible();
  await expect(chart.getByText('View chart data as a table', { exact: true })).toHaveCount(0);
  const map = page.getByRole('region', { name: 'Diabetes: QOF prevalence map' });
  await expect(map).toBeVisible();
  const mapBox = await map.boundingBox();
  const chartBox = await chart.boundingBox();
  expect(chartBox?.y).toBeGreaterThan((mapBox?.y ?? 0) + (mapBox?.height ?? 0));
  await page.getByRole('tablist').evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: testInfo.outputPath('comparison-charts.png') });
  await expectNoAccessibilityViolations(page, testInfo);
  await page.getByLabel('Colour areas by', { exact: true }).selectOption('yes');
  await expect(page).toHaveURL(/quintile-241=yes/);
  await expect(chart).toContainText(
    'Quintiles rank values across all areas of the same geography level.',
  );
  await expect(chart.locator('.recharts-bar-rectangle path').first()).toHaveAttribute(
    'fill',
    /#c5eee9|#84cac2|#27a096|#027068|#004842/,
  );
  await openIndicatorPage(page, `${MORTALITY_PATH}?tab-indicator=inequalities`);
  await expect(
    page
      .getByRole('application', { name: /^Inequalities:/ })
      .locator('.recharts-bar-rectangle')
      .first(),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await openIndicatorPage(page, `${MORTALITY_PATH}?compareWith=40501`);
  const scatter = page.getByRole('application', {
    name: /^Under 75 mortality rate from all causes, female compared with Under 75 mortality rate from cancer, female/,
  });
  await expect(scatter.locator('.recharts-scatter-symbol').first()).toBeVisible();
  await page.getByRole('button', { name: 'Swap axis' }).click();
  await expect(
    page.getByRole('application', {
      name: /^Under 75 mortality rate from cancer, female compared with Under 75 mortality rate from all causes, female/,
    }),
  ).toBeVisible();
  const comparisonChart = page.locator('#compare-chart-section');
  await expect(
    comparisonChart.getByRole('rowheader', { name: 'England', exact: true }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps the comparison table usable beside the geography controls on tablets', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(page, `${MORTALITY_PATH}?tab-indicator=areas`);
  const panel = page.getByRole('tabpanel', { name: 'Compare areas', exact: true });
  for (const width of [641, 768, 834, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    const table = await panel.locator('.fphd-area-table').boundingBox();
    const map = await panel.locator('.fphd-map-space').boundingBox();
    expect(table?.width).toBeGreaterThanOrEqual(300);
    expect(map?.y).toBeGreaterThanOrEqual((table?.y ?? 0) + (table?.height ?? 0));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await expectNoAccessibilityViolations(page, testInfo);
});

async function comparisonBars(page: Page, path: string) {
  await openIndicatorPage(page, `${path}?tab-indicator=areas`);
  const table = page.getByRole('table', { name: /Table of area comparisons/ });
  await expect(table).toBeVisible();
  return (comparison: string) =>
    table
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: comparison, exact: true }) })
      .first()
      .locator('.fphd-comparison-bar rect')
      .nth(1);
}

test('colours Compare areas bars by comparison with England for an indicator with no polarity', async ({
  page,
}) => {
  const bar = await comparisonBars(
    page,
    '/indicator/attended-contacts-with-community-and-outpatient-mental-health-services-per-100000',
  );
  await expect(bar('Higher')).toHaveAttribute('fill', '#0E3F69');
  await expect(bar('Higher')).toHaveAttribute('stroke', '#0b0c0c');
  await expect(bar('Lower')).toHaveAttribute('fill', '#CEE0F3');
  const england = page
    .getByRole('table', { name: /Table of area comparisons/ })
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'England (benchmark)' }) })
    .locator('.fphd-comparison-bar rect')
    .nth(1);
  await expect(england).toHaveAttribute('fill', '#b1b4b6');
  await expect(england).not.toHaveAttribute('stroke', /./);
});

test('colours the Chart of area comparison the same way for an indicator with no polarity', async ({
  page,
}) => {
  await openIndicatorPage(
    page,
    '/indicator/attended-contacts-with-community-and-outpatient-mental-health-services-per-100000?tab-indicator=areas',
  );
  const chart = page.getByRole('region', { name: /^Compare areas: Attended contacts/ });
  const fills = chart.locator('.recharts-bar-rectangle path');
  await expect(fills.first()).toBeVisible();
  expect(
    new Set(await fills.evaluateAll((bars) => bars.map((bar) => bar.getAttribute('fill')))),
  ).toEqual(new Set(['#0E3F69', '#CEE0F3']));
  const key = chart.getByRole('list', { name: 'Comparison key' });
  await expect(
    key.getByRole('listitem').filter({ hasText: 'Higher than England' }).locator('rect'),
  ).toHaveAttribute('fill', '#0E3F69');
  await expect(
    key.getByRole('listitem').filter({ hasText: 'Lower than England' }).locator('rect'),
  ).toHaveAttribute('fill', '#CEE0F3');
});

test('gives each area bar a 1px dark border and keeps the colours of indicators with polarity', async ({
  page,
}) => {
  const bar = await comparisonBars(
    page,
    '/indicator/mortality-rate-for-deaths-involving-diabetes-all-ages',
  );
  for (const [comparison, fill] of [
    ['Better', '#8ED973'],
    ['Similar', '#FFC000'],
    ['Worse', '#C00000'],
  ] as const) {
    await expect(bar(comparison)).toHaveAttribute('fill', fill);
    await expect(bar(comparison)).toHaveAttribute('stroke', '#0b0c0c');
  }
  const chart = page.getByRole('region', { name: /^Compare areas: Mortality rate/ });
  await expect(
    chart
      .getByRole('list', { name: 'Comparison key' })
      .getByRole('listitem')
      .filter({ hasText: 'Similar to England' })
      .locator('rect'),
  ).toHaveAttribute('fill', '#ffc000');
});

test('keeps a pending geography choice when sorting the area table', async ({ page }, testInfo) => {
  await page.getByRole('tab', { name: 'Compare areas', exact: true }).click();
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const request = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pattern = '**/indicator/*.data?*';
  await page.route(pattern, async (route) => {
    started();
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await page
      .getByRole('combobox', { name: 'Type of geography', exact: true })
      .selectOption('Statistical regions');
    await request;
    await page
      .getByRole('combobox', { name: 'Sort by:', exact: true })
      .selectOption('alphabetical');
  } finally {
    release();
  }
  await expect(page).toHaveURL(/areaType=Statistical/);
  await expect(page).toHaveURL(/areaSort=alphabetical/);
  await expect(page.getByRole('combobox', { name: 'Type of geography', exact: true })).toHaveValue(
    'Statistical regions',
  );
  await expect(
    page
      .getByRole('table', { name: /Table of area comparisons/ })
      .getByRole('rowheader', { name: 'London', exact: true }),
  ).toBeVisible();
  await page.unroute(pattern);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps the full tab labels in one connected row at tablet and desktop widths', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(page, `${MORTALITY_PATH}?tab-indicator=about`);
  for (const width of [834, 768, 641, 960, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.getByRole('tab')).toHaveText([
      'Indicator',
      'Compare areas',
      'Compare indicators',
      'Inequalities',
      'About this indicator',
    ]);
    const boxes = await page.locator('.govuk-tabs__list-item').evaluateAll((items) =>
      items.map((item) => {
        const rect = item.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
      }),
    );
    expect(
      Math.max(...boxes.map(({ top }) => top)) - Math.min(...boxes.map(({ top }) => top)),
    ).toBeLessThanOrEqual(5);
    expect(Math.max(...boxes.map(({ right }) => right))).toBeLessThanOrEqual(width);
    const inactiveHeights = await page
      .locator('.govuk-tabs__list-item:not(.govuk-tabs__list-item--selected)')
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height));
    expect(Math.max(...inactiveHeights) - Math.min(...inactiveHeights)).toBeLessThanOrEqual(1);
    expect(
      Math.max(...boxes.map(({ bottom }) => bottom)) -
        Math.min(...boxes.map(({ bottom }) => bottom)),
    ).toBeLessThanOrEqual(1);
    if (width === 641) {
      const rowPosition = () =>
        page.getByRole('tablist').evaluate((element) => {
          const { top, height } = element.getBoundingClientRect();
          return { top: top + window.scrollY, height };
        });
      const initial = await rowPosition();
      for (const label of ['Compare areas', 'About this indicator']) {
        await page.getByRole('tab', { name: label, exact: true }).click();
        await expect(page.getByRole('tabpanel', { name: label, exact: true })).not.toHaveAttribute(
          'aria-busy',
          'true',
        );
        const current = await rowPosition();
        expect(Math.abs(current.top - initial.top)).toBeLessThanOrEqual(1);
        expect(Math.abs(current.height - initial.height)).toBeLessThanOrEqual(1);
      }
    }
    await expect(page.locator('.fphd-tabs__navigation')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const selected = await page.locator('.govuk-tabs__list-item--selected').boundingBox();
    const panel = await page.getByRole('tabpanel', { name: 'About this indicator' }).boundingBox();
    expect(
      Math.abs((selected?.y ?? 0) + (selected?.height ?? 0) - (panel?.y ?? 0)),
    ).toBeLessThanOrEqual(2);
  }
  await expectNoAccessibilityViolations(page, testInfo);
});

test('shows Contents links and every section on first load on small screens', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 1000 });
  await page.goto(MORTALITY_PATH);
  await expect(page.locator('.govuk-tabs')).not.toHaveClass(/fphd-tabs--ssr/);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('tablist')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: `${MORTALITY_NAME} contents`, exact: true }),
  ).toBeVisible();
  const ids = [
    'indicator-data',
    'indicator-compare-areas',
    'indicator-compare-indicators',
    'indicator-inequalities',
    'indicator-about',
  ];
  const labels = [
    'Indicator',
    'Compare areas',
    'Compare indicators',
    'Inequalities',
    'About this indicator',
  ];
  for (const [index, label] of labels.entries()) {
    await expect(
      page.locator('.govuk-tabs__list').getByRole('link', { name: label, exact: true }),
    ).toHaveAttribute('href', new RegExp(`#${ids[index]}$`));
    await expect(
      page.locator(`#${ids[index]}`).getByRole('heading', { level: 2, name: label, exact: true }),
    ).toBeVisible();
  }
  await expect(page.getByRole('region', { name: `${MORTALITY_NAME} trend chart` })).toBeVisible();
  const map = page.getByRole('region', { name: `${MORTALITY_NAME} map` });
  await expect(map).toBeVisible();
  await page
    .locator('.govuk-tabs__list')
    .getByRole('link', { name: 'Compare areas', exact: true })
    .click();
  await expect(page).toHaveURL(/#indicator-compare-areas$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await expectNoAccessibilityViolations(page, testInfo);
  await page
    .locator('.govuk-tabs__list')
    .getByRole('link', { name: 'About this indicator', exact: true })
    .click();
  await expect(page).toHaveURL(/#indicator-about$/);
  await page.setViewportSize({ width: 641, height: 1000 });
  await expect(page.getByRole('tab', { name: 'About this indicator' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('keeps the indicator comparison controls accessible in the stacked mobile view', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 1000 });
  await page.goto(`${MORTALITY_PATH}?compareWith=241`);
  await expect(page.locator('.govuk-tabs')).not.toHaveClass(/fphd-tabs--ssr/);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Indicator comparison scatter chart' }),
  ).toBeVisible();
  const ids = await page
    .locator('[id]')
    .evaluateAll((elements) => elements.map((element) => element.id));
  expect(ids.length).toBe(new Set(ids).size);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps the primary indicator when a shared comparison is unavailable', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(
    page,
    `${MORTALITY_PATH}?compareWith=no-such-indicator&tab-indicator=compare&as=E08000003`,
  );
  await expect(page).toHaveURL(`${MORTALITY_PATH}?tab-indicator=compare&as=E08000003`);
  await expect(page.getByRole('heading', { level: 1, name: MORTALITY_NAME })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Search for an indicator' })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps a wide trend table usable and switches tabs while its scrollbar is pinned', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.setViewportSize({ width: 768, height: 700 });
  await openIndicatorPage(
    page,
    `${MORTALITY_PATH}?as=E08000003&as=E08000007&as=E08000009&cmp-108=england`,
  );
  const region = page.getByRole('region', { name: `${MORTALITY_NAME} trends over time` });
  const table = region.getByRole('table');
  await expect(table.getByRole('columnheader', { name: 'England', exact: true })).toHaveCount(1);
  await expect(table.getByRole('columnheader', { name: 'Compared with England' })).toHaveCount(3);
  const scroll = page.locator('.fphd-table-scroll').filter({ has: region });
  const bar = scroll.locator('.fphd-table-scrollbar');
  await expect(bar).toBeVisible();
  await expect(scroll.locator('.fphd-table-caption-copy')).toHaveText(
    `Table: ${MORTALITY_NAME}, 3 chosen areas`,
  );

  await region.evaluate((element) => {
    element.scrollLeft = 400;
  });
  const period = table.getByRole('columnheader', { name: 'Period', exact: true });
  const regionBox = await region.boundingBox();
  await expect
    .poll(async () => Math.round((await period.boundingBox())?.x ?? -1))
    .toBe(Math.round(regionBox?.x ?? 0));

  await table
    .locator('tbody tr')
    .nth(5)
    .evaluate((row) => {
      window.scrollTo(0, row.getBoundingClientRect().top + window.scrollY);
    });
  const header = page.locator('.fphd-sticky-header').filter({ visible: true });
  // Only this table's head pins, not those of the chart tables in closed details.
  await expect(header).toHaveCount(1);
  expect((await header.boundingBox())?.y).toBeLessThan(40);
  const floatingBar = page.locator('.fphd-table-scrollbar--floating');
  await expect(floatingBar).toBeVisible();
  expect((await floatingBar.boundingBox())?.y).toBeLessThan(10);
  expect(Math.round((await floatingBar.boundingBox())?.x ?? -1)).toBe(
    Math.round(regionBox?.x ?? 0),
  );
  await expect(header).toHaveAttribute('aria-hidden', 'true');

  // Scrolling the tab into view before clicking would unpin the bar before React deletes it.
  await page.getByRole('tab', { name: 'About this indicator', exact: true }).dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'Data attributes' })).toBeVisible();
  await expect(region).toHaveCount(0);
  await expect(floatingBar).toHaveCount(0);
  await expect(header).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('lets a table that fits keep the browser’s layout without a custom scrollbar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openIndicatorPage(page, MORTALITY_PATH);
  const region = page.getByRole('region', { name: `${MORTALITY_NAME} trends over time` });
  await expect(region.getByRole('table')).toBeVisible();
  await expect(
    page.locator('.fphd-table-scroll').filter({ has: region }).locator('.fphd-table-scrollbar'),
  ).toBeHidden();
  await region
    .locator('tbody tr')
    .nth(5)
    .evaluate((row) => window.scrollTo(0, row.getBoundingClientRect().top + window.scrollY));
  await expect(page.locator('.fphd-sticky-header').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('.fphd-table-scrollbar--floating')).toHaveCount(0);
});

test('switches the scatter between all local authorities and statistical neighbours for the selected LA', async ({
  page,
}, testInfo) => {
  await page.getByRole('tab', { name: 'Compare indicators', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Search for an indicator' })
    .fill('mortality rate from cancer');
  await page
    .getByRole('option', { name: 'Under 75 mortality rate from cancer', exact: true })
    .click();
  const panel = page.locator('#indicator-compare-indicators');
  const chart = panel.locator('#compare-chart-section');
  const marks = chart.locator('.recharts-scatter-symbol');
  await expect(marks.first()).toBeVisible();
  const all = await marks.count();
  await panel.getByRole('searchbox', { name: 'Highlight local authorities' }).fill('West Sussex');
  await panel.getByRole('checkbox', { name: 'West Sussex', exact: true }).check();
  await expect(panel.getByRole('link', { name: 'Remove West Sussex filter' })).toBeVisible();
  const neighbour = panel.getByRole('checkbox', { name: 'Statistical neighbours for West Sussex' });
  await neighbour.check();
  await expect(marks).toHaveCount(17);
  await expect(chart.getByRole('list', { name: 'Chart key' })).toContainText(
    'West Sussex and its statistical neighbours (16)',
  );
  await expect(
    chart.getByText(
      'Show data for all 16 areas plotted (West Sussex and its statistical neighbours)',
    ),
  ).toBeVisible();
  await expect(chart.locator('circle[fill="#12436d"][stroke="#fff"]')).toHaveCount(1);
  await expect(chart.locator('.recharts-scatter-symbol polygon[fill="#801650"]')).toHaveCount(1);
  await chart.getByRole('checkbox', { name: 'Show line of best fit and correlation (r)' }).check();
  await expect(chart.locator('.recharts-reference-line line')).toHaveAttribute('stroke', '#ca3535');
  await expect(chart.getByRole('rowheader', { name: 'Correlation (r, estimated)' })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await neighbour.uncheck();
  await expect(marks).toHaveCount(all);
  await panel.getByRole('link', { name: 'Remove West Sussex filter' }).click();
  await expect(chart.locator('.recharts-scatter-symbol polygon')).toHaveCount(0);
  // The chip's remove link is removed along with it, so focus moves to what the tab still shows.
  await expect(panel.locator('#indicator-compare-indicators-showing')).toBeFocused();
  await expect(
    panel.getByRole('checkbox', { name: 'Statistical neighbours for West Sussex' }),
  ).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps scatter axes, sex, correlation and controls usable at desktop and mobile widths', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(
    page,
    `${MORTALITY_PATH}?tab-indicator=compare&compareWith=40501&highlight=E10000032`,
  );
  const panel = page.locator('#indicator-compare-indicators');
  const chart = panel.locator('#compare-chart-section');
  const plot = chart.locator('.recharts-surface');
  for (const width of [1020, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(plot).toBeVisible();
    const box = await plot.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.width ?? 0) / (box?.height ?? 1)).toBeCloseTo(780 / 560, 2);
    const button = chart.getByRole('button', { name: 'Swap axis' });
    const canvas = await chart.locator('.fphd-scatter-canvas').boundingBox();
    expect(canvas?.height ?? 0).toBeCloseTo(box?.height ?? 0, 1);
    const controls = await button.boundingBox();
    expect(controls?.y).toBeGreaterThan((box?.y ?? 0) + (box?.height ?? 0));
    await expect(panel.getByRole('radio', { name: 'Female', exact: true })).toBeChecked();
    await expect(plot).toContainText('female');
    await expect(plot).toContainText('2024');
    await panel.getByRole('radio', { name: 'Male', exact: true }).check();
    await expect(panel.getByRole('radio', { name: 'Male', exact: true })).toBeChecked();
    await expect(plot).toContainText('male');
    await button.click();
    await expect(chart.getByRole('application')).toHaveAttribute(
      'aria-label',
      /^Under 75 mortality rate from cancer, male compared with/,
    );
    await button.click();
    await panel.getByRole('radio', { name: 'Female', exact: true }).check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expectNoAccessibilityViolations(page, testInfo);
  }
});

test('pairs diabetes QOF prevalence and diabetes mortality at their own latest periods', async ({
  page,
}, testInfo) => {
  await openIndicatorPage(
    page,
    '/indicator/diabetes-qof-prevalence?tab-indicator=compare&compareWith=93995',
  );
  const panel = page.locator('#indicator-compare-indicators');
  const chart = panel.locator('#compare-chart-section');
  await expect(chart.locator('.recharts-scatter-symbol').first()).toBeVisible();
  await expect(chart.getByText('No areas have values for both indicators.')).toHaveCount(0);
  await expect(chart.locator('.fphd-chart-axis-title').first()).toContainText(
    'Diabetes: QOF prevalence',
  );
  await expect(chart.locator('.fphd-chart-axis-title').first()).toContainText('2024/25');
  const mortalityAxis = (
    await chart.locator('.fphd-chart-axis-title').nth(1).locator('tspan').allTextContents()
  ).join(' ');
  expect(mortalityAxis).toContain('Mortality rate for deaths involving diabetes, all ages');
  expect(mortalityAxis).toMatch(/2022 to 2024|2024/);
  const headers = await chart.getByRole('columnheader').allTextContents();
  await chart.getByRole('button', { name: 'Swap axis' }).click();
  await expect
    .poll(async () =>
      (
        await chart.locator('.fphd-chart-axis-title').first().locator('tspan').allTextContents()
      ).join(' '),
    )
    .toBe(mortalityAxis);
  expect(await chart.getByRole('columnheader').allTextContents()).toEqual([
    headers[0],
    headers[2],
    headers[1],
  ]);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('names each geography tree on the page differently at 320px', async ({ page }) => {
  await openIndicatorPage(page, `${MORTALITY_PATH}?compareWith=241`);
  await page.setViewportSize({ width: 320, height: 800 });

  // Below tablet width every tab panel shows, so axe scans all three trees.
  const trees = page.locator('.fphd-geo-alt__tree');
  await expect(trees).toHaveCount(3);
  for (const tree of await trees.all()) await expect(tree).toBeVisible();
  await expectUniqueLandmarkNames(page);
});

test('shows the GOV.UK focus style on a geography tree reached by keyboard', async ({ page }) => {
  const panel = page.locator('#indicator-data');
  const tree = panel.getByRole('region', { name: 'Geography choices for Indicator' });
  await panel.getByRole('searchbox', { name: 'Search for a geography' }).focus();
  for (
    let presses = 0;
    presses < 5 && !(await tree.evaluate((el) => el === document.activeElement));
    presses++
  ) {
    await page.keyboard.press('Tab');
  }

  await expect(tree).toBeFocused();
  // govuk-focused-box draws a yellow ring inside a black one.
  await expect(tree).toHaveCSS(
    'box-shadow',
    'rgb(255, 221, 0) 0px 0px 0px 4px, rgb(11, 12, 12) 0px 0px 0px 8px',
  );
});

test('shows the caption of a wide trend table in full at 320px without JavaScript', async ({
  browser,
  baseURL,
}) => {
  if (baseURL === undefined) throw new Error('A base URL is required');
  const context = await browser.newContext({
    baseURL,
    storageState: INVITEE_STORAGE_STATE,
    javaScriptEnabled: false,
    viewport: { width: 320, height: 800 },
  });
  const page = await context.newPage();
  try {
    await page.goto(`${MORTALITY_PATH}?as=E08000003&as=E08000007&as=E08000009&cmp-108=england`);
    const region = page.getByRole('region', { name: `${MORTALITY_NAME} trends over time` });
    const caption = region.locator('caption');
    await expect(caption).toContainText(`Table: ${MORTALITY_NAME}, 3 chosen areas`);

    // The caption stays inside the region and its text fits the caption, including once the
    // table has scrolled sideways.
    for (const scrollLeft of [0, 600]) {
      await region.evaluate((element, left) => {
        element.scrollLeft = left;
      }, scrollLeft);
      expect(await region.evaluate((element) => element.scrollLeft)).toBe(scrollLeft);
      const regionBox = await region.boundingBox();
      const captionBox = await caption.boundingBox();
      if (!regionBox || !captionBox) throw new Error('The region and its caption must be shown');
      expect(captionBox.x).toBeGreaterThanOrEqual(regionBox.x);
      expect(captionBox.x + captionBox.width).toBeLessThanOrEqual(regionBox.x + regionBox.width);
      expect(await caption.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }
  } finally {
    await context.close();
  }
});
