import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { signInAs, submitSignIn } from '../support/sign-in.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/sign-in');
});

test('sends a visitor to the mock OIDC server, which offers the fake users', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1, name: 'Mock sign-in' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(10);
  await expect(page.getByRole('listitem').first()).toHaveText(
    'Sam Taylor data-publisher in Team A',
  );
  await expect(page.getByRole('button', { name: 'Riley Singh' })).toBeVisible();
});

test('sends a visitor without a session to sign in, then back to the page they wanted', async ({
  page,
}) => {
  await page.goto('/topics');
  await expect(page).toHaveURL('/?returnTo=%2Ftopics');

  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mock sign-in' })).toBeVisible();

  await submitSignIn(page, 'Sam Taylor');

  await expect(page).toHaveURL('/topics');
  await expect(page.getByRole('heading', { level: 1, name: 'Public health topics' })).toBeVisible();
});

test('ignores a return address that is not a page', async ({ page }) => {
  await page.goto('/sign-in?returnTo=%2Fauth%2Fsign-out');

  await submitSignIn(page, 'Sam Taylor');

  await expect(page).toHaveURL('/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Indicators' })).toBeVisible();
});

test('shows the account and signs out', async ({ page }) => {
  await signInAs(page, 'Sam Taylor');
  const navigation = page.getByRole('navigation', { name: 'Menu' });

  await navigation.getByRole('link', { name: 'Account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
  await expect(page.getByText('You are signed in as Sam Taylor')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continue to the service' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to manage indicators' }),
  ).toBeVisible();
});

test('has no WCAG 2.2 AA violations when signed in', async ({ page }, testInfo) => {
  await signInAs(page, 'Sam Taylor');
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test.describe('when sign-in is cancelled', () => {
  test('explains that it did not complete, and offers to try again', async ({ page }) => {
    await page.getByRole('button', { name: 'Cancel' }).click();

    await expect(page).toHaveURL('/sign-in-failed');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sign-in did not complete' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mock sign-in' })).toBeVisible();
  });

  test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL('/sign-in-failed');
    await expectNoAccessibilityViolations(page, testInfo);
  });
});
