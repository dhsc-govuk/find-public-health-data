import { expect, type Page, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { expectHydrated } from '../support/govuk-frontend.ts';
import {
  describeSectionPage,
  openSectionPage,
  type Section,
  taskRow,
} from '../support/section-page.ts';
import { PUBLISHER } from '../support/sign-in.ts';

const SECTION: Section = {
  key: 'research-and-statistics-links',
  taskName: 'GOV.UK research and statistics link',
};
const TITLE = 'Do you have a GOV.UK research and statistics link to add?';
const LINK_URL = 'https://www.gov.uk/government/statistics/profile-update-january-2027';

function hasLink(page: Page, answer: 'Yes' | 'No') {
  return page.getByRole('group', { name: TITLE, exact: true }).getByLabel(answer, { exact: true });
}

async function continueForm(page: Page) {
  await page.getByRole('button', { name: 'Continue' }).click();
}

test.use({ storageState: PUBLISHER.storageState });

describeSectionPage(SECTION, {
  expectUnanswered: async (page) => {
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
    await expect(page.getByRole('main').getByRole('radio', { checked: true })).toHaveCount(0);
  },
  refusal: {
    messages: ['Select whether you have a GOV.UK research and statistics link to add'],
    focuses: (page) => hasLink(page, 'Yes'),
  },
});

test('asks "Do you have a GOV.UK research and statistics link to add?" with Yes and No answers', async ({
  page,
}, testInfo) => {
  await openSectionPage(page, SECTION);

  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  await expect(hasLink(page, 'Yes')).toBeVisible();
  await expect(hasLink(page, 'No')).toBeVisible();
  // A new indicator has no earlier links.
  await expect(page.getByRole('heading', { name: 'Previous links' })).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
});

test('if Yes, asks for the URL and the link text', async ({ page }) => {
  await openSectionPage(page, SECTION);
  await expectHydrated(page);

  await expect(page.getByLabel('Enter URL')).toBeHidden();

  await hasLink(page, 'Yes').check();
  await expect(page.getByLabel('Enter URL')).toBeVisible();
  await expect(page.getByLabel('Enter link text')).toBeVisible();

  await hasLink(page, 'No').check();
  await expect(page.getByLabel('Enter URL')).toBeHidden();
});

test('both the URL and the link text are required', async ({ page }, testInfo) => {
  await openSectionPage(page, SECTION);

  await hasLink(page, 'Yes').check();
  await continueForm(page);

  await expect(page).toHaveTitle(/^Error: /);
  await expect(page.getByRole('alert').getByRole('link')).toHaveText([
    'Enter the URL',
    'Enter the link text',
  ]);
  await expect(hasLink(page, 'Yes')).toBeChecked();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('the URL must start with http:// or https://', async ({ page }) => {
  await openSectionPage(page, SECTION);

  await hasLink(page, 'Yes').check();
  await page.getByLabel('Enter URL').fill('www.gov.uk/government/statistics');
  await page.getByLabel('Enter link text').fill('Profile update: January 2027');
  await continueForm(page);

  await expect(page.getByRole('alert').getByRole('link')).toHaveText([
    'Enter a URL that starts with http:// or https://',
  ]);
  await expect(page.getByLabel('Enter URL')).toHaveValue('www.gov.uk/government/statistics');
});

test('saves the link on Continue and shows the task as completed', async ({ page }) => {
  const taskListPath = await openSectionPage(page, SECTION);
  const pagePath = new URL(page.url()).pathname;

  await hasLink(page, 'Yes').check();
  await page.getByLabel('Enter URL').fill(LINK_URL);
  await page.getByLabel('Enter link text').fill('Profile update: January 2027');
  await continueForm(page);

  await expect(page).toHaveURL(taskListPath);
  await expect(taskRow(page, SECTION.taskName)).toContainText('Completed');

  await page.goto(pagePath);
  await expect(hasLink(page, 'Yes')).toBeChecked();
  await expect(page.getByLabel('Enter URL')).toHaveValue(LINK_URL);
  await expect(page.getByLabel('Enter link text')).toHaveValue('Profile update: January 2027');
});

test('a No needs nothing more, and completes the task', async ({ page }) => {
  const taskListPath = await openSectionPage(page, SECTION);

  await hasLink(page, 'No').check();
  await continueForm(page);

  await expect(page).toHaveURL(taskListPath);
  await expect(taskRow(page, SECTION.taskName)).toContainText('Completed');
});
