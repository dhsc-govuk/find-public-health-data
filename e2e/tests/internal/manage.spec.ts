import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { ADMIN, submitSignIn } from '../support/sign-in.ts';

// Proof of life for internal-web: sign-in through the mock OIDC server is drivable, the session survives the
// redirect back, and the admin-gated route renders — the wiring every internal test needs.
test('bounces to sign in and returns an admin to the manage page', async ({ page }) => {
  await page.goto('/manage');
  await expect(page).toHaveURL('/?returnTo=%2Fmanage');

  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mock sign-in' })).toBeVisible();

  await submitSignIn(page, 'Riley Singh');

  await expect(page).toHaveURL('/manage');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Manage public health data' }),
  ).toBeVisible();
});

test.describe('as an admin', () => {
  test.use({ storageState: ADMIN.storageState });

  test.beforeEach(async ({ page }) => {
    await page.goto('/manage');
  });

  test('links to topic administration', async ({ page }) => {
    await page.getByRole('link', { name: 'Manage topics' }).click();

    await expect(page).toHaveURL('/manage/topics');
    await expect(page.getByRole('heading', { level: 1, name: 'Manage topics' })).toBeVisible();
  });

  test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
    await expectNoAccessibilityViolations(page, testInfo);
  });
});
