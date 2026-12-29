import { expect, test } from '@playwright/test';
import { expectNoAccessibilityViolations } from '../support/accessibility.ts';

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
  const tooltip = pyramid.locator('.fphd-chart-tooltip');
  await expect(tooltip).toContainText('2.57% (15,019 people)');
  await pyramid.press('ArrowRight');
  await expect(tooltip).toContainText('2.45% (14,271 people)');
  await pyramid.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps the lower tier and selected geography on Data', async ({ page }, testInfo) => {
  await page.goto(`${cornwall}?tier=lower`);
  await expect(page.getByText('Lower-tier local authority', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Data' }).click();
  await expect(page).toHaveURL(/tab-geography=data/);
  const panel = page.locator('#geography-data');
  await expect(panel.getByRole('heading', { name: /^\d+ indicators/ })).toBeVisible();
  await expect(panel.locator('tbody a').first()).toHaveAttribute('href', /\?as=E06000052$/);
  await expectNoAccessibilityViolations(page, testInfo);
  await panel.getByLabel('Sort by').selectOption('name-desc');
  await expect(page).toHaveURL(/sort=name-desc/);
  await expect(page).toHaveURL(/tier=lower/);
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
