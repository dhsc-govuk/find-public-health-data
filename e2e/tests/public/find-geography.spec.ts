import { expect, test } from '@playwright/test';
import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { expectErrorSummaryReady, expectHydrated } from '../support/govuk-frontend.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/geography');
});

test('presents two searches, England and the six collapsed levels', async ({ page }, testInfo) => {
  await expectHydrated(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find data for a geography');
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Home' }),
  ).toHaveAttribute('href', '/');
  await expect(page.getByRole('heading', { name: 'Browse geographies' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Search by postcode' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'England', exact: true })).toHaveAttribute(
    'href',
    '/geography/E92000001',
  );
  const tree = page.getByRole('group', { name: 'Geographies grouped by level' });
  await expect(tree.locator('details:not([open]) summary')).toHaveText([
    'Integrated care boards (ICBs)',
    'Upper-tier local authorities',
    'Lower-tier local authorities',
    'Middle layer super output areas (MSOAs)',
    'NHS regions',
    'Statistical regions',
  ]);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('filters as you type and restores browse expansion on clearing', async ({ page }) => {
  await expectHydrated(page);
  const input = page.getByRole('searchbox', { name: 'Search for a geography' });
  const region = page.locator('details').filter({ hasText: 'Statistical regions' });
  await region.locator('summary').click();
  await expect(region.getByRole('link').first()).toBeVisible();
  await input.fill('cOrNwAlL');
  const links = page.getByRole('link', { name: 'Cornwall', exact: true });
  await expect(links).toHaveCount(2);
  await expect(links.first()).toHaveAttribute('href', '/geography/E06000052');
  await expect(links.last()).toHaveAttribute('href', '/geography/E06000052?tier=lower');
  await input.fill('zzz-no-such-geography');
  await expect(page.getByText('No geographies match your search.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'England', exact: true })).toBeVisible();
  await input.clear();
  await expect(region.getByRole('link').first()).toBeVisible();
});

for (const [value, message] of [
  ['', 'Enter a postcode'],
  ['TR11', 'Enter a full UK postcode, like TR11 3PX'],
] as const) {
  test(`postcode validation — ${message}`, async ({ page }) => {
    const postcode = page.getByLabel('Postcode', { exact: true });
    await postcode.fill(value);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expectErrorSummaryReady(page);
    await expect(page).toHaveTitle(/^Error: Find data for a geography/);
    await expect(page.locator('.govuk-error-summary')).toBeFocused();
    await expect(page.locator('#postcode-error')).toContainText(message);
    await page.getByRole('link', { name: message }).click();
    await expect(postcode).toBeFocused();
  });
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('expands groups and submits both GET forms', async ({ page }) => {
    const region = page.locator('details').filter({ hasText: 'Statistical regions' });
    await region.locator('summary').click();
    await expect(region.getByRole('link').first()).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search for a geography' }).fill('Cornwall');
    await page.getByRole('button', { name: 'Find geographies' }).click();
    await expect(page).toHaveURL(/\/geography\?q=Cornwall$/);
    await expect(page.getByRole('link', { name: 'Cornwall', exact: true })).toHaveCount(2);
    await page.getByLabel('Postcode', { exact: true }).fill('TR11');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/\/geography\?postcode=TR11$/);
    await expect(page.getByRole('alert')).toContainText('Enter a full UK postcode, like TR11 3PX');
  });
});

test('an unknown postcode is an ordinary result', async ({ page }) => {
  await page.getByLabel('Postcode', { exact: true }).fill('zz11zz');
  await page.getByLabel('Postcode', { exact: true }).press('Enter');
  await expect(
    page.getByRole('heading', { name: 'We could not find any areas for ZZ1 1ZZ' }),
  ).toBeFocused();
  await expect(page.getByText(/only covers postcodes in England/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('lists both Cornwall tiers and England last', async ({ page }) => {
  await page.getByLabel('Postcode', { exact: true }).fill('tr113px');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Geographies available for TR11 3PX' }),
  ).toBeFocused();
  const table = page.getByRole('table');
  const links = table.getByRole('link', { name: 'Cornwall', exact: true });
  await expect(links).toHaveCount(2);
  await expect(links.last()).toHaveAttribute('href', '/geography/E06000052?tier=lower');
  await expect(table.getByRole('row').last()).toContainText('England');
});
