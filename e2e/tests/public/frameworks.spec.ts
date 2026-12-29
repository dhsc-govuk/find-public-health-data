import { expect, test } from '@playwright/test';
import { expectNoAccessibilityViolations } from '../support/accessibility.ts';

const phof = 'Public Health Outcomes Framework';
const lof = 'Local Outcomes Framework';

test('lists only the Public Health Outcomes Framework and Local Outcomes Framework', async ({
  page,
}, testInfo) => {
  await page.goto('/frameworks-and-programmes');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Frameworks and programmes' }),
  ).toBeVisible();
  await expect(
    page.getByText(
      'Indicators grouped by the national frameworks and programmes they are used to monitor.',
    ),
  ).toBeVisible();
  await expect(page.locator('.fphd-card-list').getByRole('heading', { level: 2 })).toHaveText([
    phof,
    lof,
  ]);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('searches framework names and descriptions and shows an empty state', async ({
  page,
}, testInfo) => {
  await page.goto('/frameworks-and-programmes');
  const search = page.getByRole('searchbox', { name: 'Search for frameworks and programmes' });
  await search.fill('living standards');
  await expect(page.locator('.fphd-card-list').getByRole('heading', { level: 2 })).toHaveText([
    lof,
  ]);
  await expectNoAccessibilityViolations(page, testInfo);
  await search.fill('no matching framework');
  await expect(page.getByText('No frameworks or programmes match your search.')).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await search.fill('');
  await page.getByRole('link', { name: phof, exact: true }).click();
  await expect(page).toHaveURL('/frameworks-and-programmes/public-health-outcomes');
  await expect(page.getByRole('heading', { level: 1, name: phof })).toBeVisible();
});

test('opens the framework index from the header navigation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Frameworks and programmes', exact: true }).click();
  await expect(page).toHaveURL('/frameworks-and-programmes');
});

test.describe('framework search without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('filters framework cards on a form submission', async ({ page }) => {
    await page.goto('/frameworks-and-programmes');
    await page
      .getByRole('searchbox', { name: 'Search for frameworks and programmes' })
      .fill('local');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.locator('.fphd-card-list').getByRole('heading', { level: 2 })).toHaveText([
      lof,
    ]);
  });
});
