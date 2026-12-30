import { expect, test } from '@playwright/test';
import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { downloadFrom } from '../support/downloads.ts';
import { expectHydrated } from '../support/govuk-frontend.ts';

const cornwall = '/geography/E06000052';

test('shows local and national population figures and supports keyboard exploration', async ({
  page,
}, testInfo) => {
  await page.goto(cornwall);
  await expect(page).toHaveTitle(/^Cornwall \(upper-tier local authority\)/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Cornwall');
  await expect(
    page.getByRole('heading', { name: 'Demographic information for Cornwall' }),
  ).toBeVisible();
  const pyramid = page.getByRole('application', {
    name: /^Resident population pyramid for Cornwall, 2024\./,
  });
  await expect(pyramid.locator('.recharts-bar-rectangle')).toHaveCount(38);
  await expect(pyramid.locator('.recharts-line-curve')).toHaveCount(2);
  await pyramid.press('End');
  await pyramid.press('ArrowUp');
  const tooltip = page.locator('.fphd-population .fphd-chart-tooltip');
  await expect(tooltip).toContainText('2.57% (15,019 people)');
  await pyramid.press('ArrowRight');
  await expect(tooltip).toContainText('2.45% (14,271 people)');
  await pyramid.press('Escape');
  await expect(tooltip).toHaveCount(0);
  const plot = await pyramid.boundingBox();
  if (!plot) throw new Error('The pyramid is not visible');
  // The oldest band's bars are short, so this point is in its row but beside its bar.
  await page.mouse.click(plot.x + 130, plot.y + 50);
  await page.mouse.move(plot.x + plot.width / 2, plot.y + plot.height + 40);
  await expect(tooltip).toContainText('Age band: 90 and over');
  await expect(tooltip).toContainText('Sex: Male');
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('sums up the indicators, what stands out and the statistical neighbours', async ({
  page,
}, testInfo) => {
  await page.goto('/geography/E08000003');
  await expectHydrated(page);
  const overview = page.locator('#geography-overview');
  await expect(
    overview.getByRole('heading', { name: /^Manchester has \d+ indicators in total$/ }),
  ).toBeVisible();
  const worst = overview.getByRole('button', {
    name: /^In the worst 10% of upper-tier local authorities in England \d+ indicators?$/,
  });
  await worst.click();
  await expect(
    overview.getByRole('table', {
      name: 'In the worst 10% of upper-tier local authorities in England',
    }),
  ).toContainText(/\d+(st|nd|rd|th) of 1\d\d/);
  await expectNoAccessibilityViolations(page, testInfo);
  const neighbours = overview.locator('.fphd-neighbour-list').getByRole('link');
  await expect(neighbours).toHaveCount(15);
  await overview.getByRole('link', { name: /getting better$/ }).click();
  await expect(page).toHaveURL(/tab-geography=data&sort=trend-better#geography-data$/);
  await expect(page.locator('#geography-data tbody tr').first()).toContainText('getting better');
  await page.goBack();
  await neighbours.first().click();
  await expect(page).toHaveURL(/\/geography\/E\d{8}$/);
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText('Manchester');
});

test('takes a phone from the overview to the indicators', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(cornwall);
  await expectHydrated(page);
  await page.getByRole('link', { name: 'View all indicators for Cornwall' }).click();
  await expect(page).toHaveURL(/tab-geography=data#geography-data$/);
  await expect(page.locator('#geography-data').getByRole('heading').first()).toBeInViewport();
});

test('keeps the lower tier and selected geography on Data', async ({ page }, testInfo) => {
  await page.goto(`${cornwall}?tier=lower`);
  await expectHydrated(page);
  await expect(page.getByText('Lower-tier local authority', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Data' }).click();
  await expect(page).toHaveURL(/tab-geography=data/);
  const panel = page.locator('#geography-data');
  await expect(panel.getByRole('heading', { name: /^\d+ indicators/ })).toBeVisible();
  await expect(panel.locator('tbody a').first()).toHaveAttribute(
    'href',
    /\?as=E06000052&tier-E06000052=lower$/,
  );
  await expectNoAccessibilityViolations(page, testInfo);
  await panel.getByLabel('Sort by').selectOption('name-desc');
  await expect(page).toHaveURL(/sort=name-desc/);
  await expect(page).toHaveURL(/tier=lower/);
});

for (const width of [375, 1280]) {
  test(`keeps every Data choice made while the last one loads at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(width === 375 ? cornwall : `${cornwall}?tab-geography=data`);
    await expectHydrated(page);
    const panel = page.locator('#geography-data');
    await panel.getByRole('button', { name: 'Topics and types', exact: true }).click();
    await panel.getByRole('button', { name: 'Table columns', exact: true }).click();
    await page.route(/\.data\?/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue().catch(() => {});
    });
    await panel.getByLabel('Sort by').selectOption('name-desc');
    await panel.getByRole('checkbox', { name: 'Data last updated' }).click();
    await panel.getByRole('searchbox').fill('a');
    await panel.getByRole('searchbox').press('Enter');
    await panel.getByRole('checkbox', { name: 'Diabetes', exact: true }).click();
    await expect(page).toHaveURL(/t=diabetes/);
    const params = new URL(page.url()).searchParams;
    expect(params.get('sort')).toBe('name-desc');
    expect(params.get('q')).toBe('a');
    expect(params.get('columns-topic')).not.toContain('updated');
    await expect(panel.getByRole('checkbox', { name: 'Diabetes', exact: true })).toBeChecked();
  });
}

test('filters and sorts local indicators and downloads the displayed columns', async ({ page }) => {
  await page.goto(`${cornwall}?tier=lower&tab-geography=data`);
  await expectHydrated(page);
  const panel = page.locator('#geography-data');
  const count = panel.getByRole('heading', { name: /^[\d,]+ indicators?$/ });
  const total = async () => Number((await count.innerText()).split(' ')[0]?.replaceAll(',', ''));
  const before = await total();
  await panel.getByRole('button', { name: 'Topics and types', exact: true }).click();
  const diabetes = panel.getByRole('checkbox', { name: 'Diabetes', exact: true });
  await diabetes.check();
  await expect(page).toHaveURL(/t=diabetes/);
  await expect.poll(total).toBeLessThan(before);
  const filtered = await total();
  expect(filtered).toBeGreaterThan(0);
  await panel.getByLabel('Sort by').selectOption('name-desc');
  await expect(page).toHaveURL(/sort=name-desc/);
  await expect(page).toHaveURL(/tier=lower/);
  await expect(diabetes).toBeChecked();
  expect(await total()).toBe(filtered);
  const updated = panel.getByRole('columnheader', { name: 'Data last updated' });
  await expect(updated).toBeVisible();
  await panel.getByRole('button', { name: 'Table columns', exact: true }).click();
  await panel.getByRole('checkbox', { name: 'Data last updated' }).uncheck();
  await expect(updated).toHaveCount(0);
  await expect(page).toHaveURL(/sort=name-desc.*columns-topic=/);
  await panel.getByText('Download or share data', { exact: true }).click();
  const { text } = await downloadFrom(page, 'Download filtered data (CSV)', 'link');
  expect(text.split(/\r?\n/)[0]).toBe(
    'Indicator,Topics,Unit,Most recent period,Cornwall trend (last 5 periods),Cornwall calculated value,Cornwall period,Cornwall comparison summary,England calculated value',
  );
});

test('England has no self-comparison and an ICB without bands has no chart', async ({ page }) => {
  await page.goto('/geography/E92000001');
  await expect(page.getByRole('application').locator('.recharts-bar-rectangle')).toHaveCount(38);
  await expect(page.locator('.recharts-line-curve')).toHaveCount(0);
  await expect(page.locator('#geography-overview thead th')).toHaveCount(5);
  await page.goto('/geography/E54000037');
  await expect(
    page.getByText('Population by age and sex is not available for Devon.'),
  ).toBeVisible();
  await expect(page.getByRole('application')).toHaveCount(0);
});

test('unknown geography uses the not-found boundary', async ({ page }) => {
  const response = await page.goto('/geography/E06099999');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('provides population rows, tabs and a working sort form', async ({ page }) => {
    await page.goto(cornwall);
    const table = page.getByRole('table', {
      name: /Resident population of Cornwall by age band and sex, 2024/,
    });
    await expect(table.locator('tbody tr')).toHaveCount(19);
    await expect(table.locator('tbody tr').nth(1).locator('td')).toHaveText([
      '15,019',
      '2.57',
      '14,271',
      '2.45',
      '2.97',
      '2.83',
    ]);
    await page.getByRole('link', { name: 'Data', exact: true }).click();
    await page.getByLabel('Sort by').selectOption('name-desc');
    await page.getByRole('button', { name: 'Sort indicators' }).click();
    await expect(page).toHaveURL(/sort=name-desc/);
    await expect(page.locator('#geography-data tbody a').first()).toBeVisible();
  });
});
