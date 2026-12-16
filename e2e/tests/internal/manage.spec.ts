import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { submitSignIn } from '../support/sign-in.ts';

// Proof of life for internal-web: sign-in through the mock OIDC server is drivable, the session survives the
// redirect back, and the admin-gated route renders — the wiring every internal test needs.
test('bounces to sign in and returns an admin to the topic dashboard', async ({
  page,
}, testInfo) => {
  await page.goto('/manage/topics');
  await expect(page).toHaveURL('/?returnTo=%2Fmanage%2Ftopics');

  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mock sign-in' })).toBeVisible();

  await submitSignIn(page, 'Riley Singh');

  await expect(page).toHaveURL('/manage/topics');
  await expect(page.getByRole('heading', { level: 1, name: 'Topics' })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});
