import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { NO_ACCESS } from '../support/private-beta.ts';

const fingertipsContactUrl =
  'https://fingertips.phe.org.uk/profile/guidance/supporting-information/contactus';

test('reaches the contact page from Contact us in the site menu', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('navigation').getByRole('link', { name: 'Contact us' }).click();

  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Contact us' })).toBeVisible();
});

test('reaches the contact page from Contact in the footer', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('contentinfo').getByRole('link', { name: 'Contact', exact: true }).click();

  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Contact us' })).toBeVisible();
});

test('tells private beta participants to follow their onboarding guidance', async ({ page }) => {
  await page.goto('/contact');

  await expect(
    page.getByText('please follow the guidance you were given in your onboarding information'),
  ).toBeVisible();
});

test('sends queries about the live Fingertips service to the Fingertips contact page', async ({
  page,
}) => {
  await page.goto('/contact');

  await expect(
    page.getByRole('main').getByRole('link', { name: 'existing contact routes' }),
  ).toHaveAttribute('href', fingertipsContactUrl);
});

test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
  await page.goto('/contact');
  await expectNoAccessibilityViolations(page, testInfo);
});

test.describe('without private beta access', () => {
  test.use({ storageState: NO_ACCESS });

  test('reaches the contact page from the private beta sign-in page', async ({ page }) => {
    await page.goto('/private-beta');

    await page.getByRole('contentinfo').getByRole('link', { name: 'Contact', exact: true }).click();

    await expect(page).toHaveURL(/\/contact$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Contact us' })).toBeVisible();
  });
});
