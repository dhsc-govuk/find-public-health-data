import { expect, test } from '@playwright/test';
import { parse } from 'csv-parse/sync';
import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { downloadFrom } from '../support/downloads.ts';
import {
  expectAreaSummaryChoicesKept,
  expectChoicesKeptByGeographies,
  expectChoicesKeptWhileLoading,
  expectSortKeptByClearedFilter,
  expectSortKeptByColumnChange,
  openTopicPage,
} from '../support/topic-page.ts';

const phof = '/frameworks-and-programmes/public-health-outcomes';
const lof = '/frameworks-and-programmes/local-outcomes-health-and-wellbeing-domain';

test('shows the Public Health Outcomes Framework overview and all topic-style tabs', async ({
  page,
}, testInfo) => {
  await openTopicPage(page, phof);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Public Health Outcomes Framework' }),
  ).toBeVisible();
  await expect(page).toHaveTitle(/^Public Health Outcomes Framework - /);
  await expect(
    page.locator('#topic-overview').getByText(/It focuses on two high level outcomes:/),
  ).toBeVisible();
  await expect(
    page.locator('#topic-overview').getByRole('heading', { name: /has 5 indicators in total/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'View all Public Health Outcomes Framework indicators' }),
  ).toBeVisible();
  for (const name of ['Overview', 'Data', 'Area summaries', 'More information'])
    await expect(page.getByRole('tab', { name, exact: true })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Frameworks and programmes' })
    .click();
  await expect(page).toHaveURL('/frameworks-and-programmes');
});

test('filters and sorts framework data and downloads a CSV without subtopics', async ({
  page,
}, testInfo) => {
  await openTopicPage(page, `${phof}?tab-topic=data`);
  const panel = page.locator('#topic-data');
  await expect(
    panel.getByRole('heading', { level: 2, name: '5 indicators', exact: true }),
  ).toBeVisible();
  await expect(panel.getByText('Subtopics and types', { exact: true })).toHaveCount(0);
  const sort = panel.getByRole('combobox', { name: 'Sort by', exact: true });
  await expect(sort.locator('option[value^="subtopic-"]')).toHaveCount(0);
  await sort.selectOption('trend-better');
  await expect(page).toHaveURL(
    /frameworks-and-programmes\/public-health-outcomes\?.*sort=trend-better/,
  );
  await expect(panel.getByRole('table')).toBeVisible();
  await panel.getByText('Download or share data', { exact: true }).click();
  const csv = await downloadFrom(page, 'Download filtered data (CSV)', 'link');
  const records = parse(csv.text) as string[][];
  expect(records[0]).not.toContain('Subtopic');
  expect(records.length).toBeGreaterThan(1);
  expect(csv.filename).toBe('public-health-outcomes-data.csv');
  await expectNoAccessibilityViolations(page, testInfo);
  const search = panel.getByRole('searchbox', {
    name: 'Search Public Health Outcomes Framework indicators',
  });
  await search.fill('no matching indicator');
  await search.press('Enter');
  await expect(
    panel.getByText('No indicators match your selected filters or search terms.'),
  ).toBeVisible();
  await expect(page).toHaveURL(/frameworks-and-programmes/);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps a sort when a column is hidden straight after it', async ({ page }) => {
  await expectSortKeptByColumnChange(page, `${phof}?tab-topic=data`, 'mortality');
});

for (const width of [375, 1280]) {
  test(`keeps every Data choice made while the last one loads at ${width}px`, async ({ page }) => {
    await expectChoicesKeptWhileLoading(page, phof, width);
  });

  test(`keeps every Data choice when geographies change while they load at ${width}px`, async ({
    page,
  }) => {
    await expectChoicesKeptByGeographies(page, phof, width);
  });
}

test('keeps an Area summaries geography type when a filter is ticked while it loads', async ({
  page,
}) => {
  await expectAreaSummaryChoicesKept(page, phof);
});

test('keeps a sort when the only filter is cleared while it loads', async ({ page }) => {
  await expectSortKeptByClearedFilter(page, phof);
});

test('ignores a topic filter, which a framework page does not offer', async ({ page }) => {
  await openTopicPage(page, `${phof}?tab-topic=data&t=cancer`);
  await expect(
    page
      .locator('#topic-data')
      .getByRole('heading', { level: 2, name: '5 indicators', exact: true }),
  ).toBeVisible();
});

test('opens every indicator from the overview, whatever the Data tab was searched for', async ({
  page,
}) => {
  await openTopicPage(page, `${phof}?tab-topic=overview&q=no+matching+indicator`);
  await page
    .getByRole('link', { name: 'View all Public Health Outcomes Framework indicators' })
    .click();
  await expect(
    page
      .locator('#topic-data')
      .getByRole('heading', { level: 2, name: '5 indicators', exact: true }),
  ).toBeVisible();
});

test('shows framework area summaries and more information', async ({ page }, testInfo) => {
  await openTopicPage(page, phof);
  await page.getByRole('tab', { name: 'Area summaries', exact: true }).click();
  await expect(page.locator('#topic-area-summaries').getByRole('table')).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await page.getByRole('tab', { name: 'More information', exact: true }).click();
  await expect(
    page.getByRole('link', {
      name: 'Release calendar for the Office for Health Improvement and Disparities',
    }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('renders the Local Outcomes Framework with zero indicators', async ({ page }, testInfo) => {
  await openTopicPage(page, lof);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Local Outcomes Framework' }),
  ).toBeVisible();
  await expect(
    page.locator('#topic-overview').getByRole('heading', { name: /has 0 indicators in total/ }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await page.getByRole('tab', { name: 'Data', exact: true }).click();
  await expect(
    page
      .locator('#topic-data')
      .getByText('No indicators match your selected filters or search terms.'),
  ).toBeVisible();
  for (const name of ['Types', 'About the data'])
    await expect(
      page.locator('#topic-data').getByRole('button', { name, exact: true }),
    ).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
  await page.getByRole('tab', { name: 'Area summaries', exact: true }).click();
  await expect(
    page
      .locator('#topic-area-summaries')
      .getByText(/No indicators in this framework have data for/),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('answers an unknown framework with the not-found page', async ({ page }) => {
  const response = await page.goto('/frameworks-and-programmes/unknown');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
});

test.describe('framework data without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('renders framework tables and empty states on the server', async ({ page }) => {
    await page.goto(`${phof}?tab-topic=data`);
    await expect(page.locator('#topic-data').getByRole('table')).toBeVisible();
    await page.goto(`${lof}?tab-topic=data`);
    await expect(
      page
        .locator('#topic-data')
        .getByText('No indicators match your selected filters or search terms.'),
    ).toBeVisible();
  });

  test('keeps the chosen table columns when a filter is applied', async ({ page }) => {
    await page.goto(`${phof}?tab-topic=data`);
    const panel = page.locator('#topic-data');
    const form = (param: string) =>
      panel
        .locator('form')
        .filter({ has: page.locator(`input[type="checkbox"][name="${param}"]`) });
    const columns = form('columns-topic');
    for (const column of await columns.getByRole('checkbox').all()) await column.uncheck();
    for (const value of ['period', 'value'])
      await columns.locator(`input[type="checkbox"][value="${value}"]`).check();
    await columns.getByRole('button', { name: 'Apply columns' }).click();
    await form('vt').getByRole('checkbox').first().check();
    await form('vt').getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/[?&]vt=/);
    await expect(columns.locator('input[type="checkbox"][value="period"]')).toBeChecked();
    await expect(columns.locator('input[type="checkbox"][value="value"]')).toBeChecked();
  });
});
