import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { signInAs } from '../support/sign-in.ts';

test.beforeEach(async ({ page }) => {
  await signInAs(page, 'Sam Taylor');
});

test('turns a publisher away from the topic dashboard', async ({ page }) => {
  const response = await page.goto('/manage/topics');
  await expect(page).toHaveURL('/access-denied');
  expect(response?.status()).toBe(403);
  await expect(page.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
});

test('turns a publisher away from the admin pages', async ({ page }) => {
  for (const path of [
    '/manage/topics/new',
    '/manage/topics/00000000-0000-7000-8000-000000000000',
  ]) {
    const response = await page.goto(path);
    await expect(page, path).toHaveURL('/access-denied');
    expect(response?.status(), path).toBe(403);
  }
});

test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
  await page.goto('/manage/topics');
  await expect(page).toHaveURL('/access-denied');
  await expectNoAccessibilityViolations(page, testInfo);
});
