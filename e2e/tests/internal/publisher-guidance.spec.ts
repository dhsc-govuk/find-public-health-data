import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { expectHydrated } from '../support/govuk-frontend.ts';
import { openSectionPage } from '../support/section-page.ts';
import { IMRG_REVIEWER, PUBLISHER } from '../support/sign-in.ts';

const GUIDANCE_LINK = 'Related guidance for this section (opens in new tab)';

/** Expects each element to start lower down the page than the one before it. */
async function expectInOrder(elements: Locator[]) {
  const tops: number[] = [];
  for (const element of elements) {
    await expect(element).toBeVisible();
    const box = await element.boundingBox();
    if (box === null) throw new Error('An element has no box on the page');
    tops.push(box.y);
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(new Set(tops).size).toBe(tops.length);
}

/** Downloads one reference data list from the guidance, returning its file name and text. */
async function downloadReferenceList(page: Page, file: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: file, exact: true }).click(),
  ]);
  const path = await download.path();

  return { name: download.suggestedFilename(), text: await readFile(path, 'utf-8') };
}

test.describe('as a publisher', () => {
  test.use({ storageState: PUBLISHER.storageState });

  test('opens the guidance with the indicator data table format', async ({ page }) => {
    await page.goto('/publish/guidance');

    const contents = page.getByRole('navigation', { name: 'Contents' });
    await expect(contents.getByRole('link').first()).toHaveText('Indicator data table format');
    await expectInOrder([
      page.getByRole('heading', { level: 2, name: 'Indicator data table format' }),
      page.getByRole('table', { name: 'Columns' }),
      page.getByRole('heading', { level: 2, name: 'Writing accessible content' }),
    ]);
  });

  test('downloads the reference data lists a data table must match', async ({ page }) => {
    await page.goto('/publish/guidance#reference-data');

    const sexes = await downloadReferenceList(page, 'sexes.csv');
    expect(sexes.name).toBe('sexes.csv');
    expect(sexes.text).toMatch(/^\uFEFFsex,notes\r\nPersons,/);
    expect(sexes.text).toContain('\r\nFemale,\r\n');

    const areas = await downloadReferenceList(page, 'areas.csv');
    expect(areas.name).toBe('areas.csv');
    expect(areas.text).toMatch(/^\uFEFFarea_code,area_name,area_type\r\n/);
    expect(areas.text).toContain('\r\nE92000001,England,');
  });

  test('shows a publisher the guidance, with its contents', async ({ page }) => {
    await page.goto('/publish/guidance');
    await expectHydrated(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Publisher guidance' })).toBeVisible();
    const contents = page.getByRole('navigation', { name: 'Contents' });
    await contents.getByRole('link', { name: 'Formatting text with markdown' }).click();
    await expect(page).toHaveURL('/publish/guidance#markdown');
    await expect(
      page.getByRole('heading', { level: 2, name: 'Formatting text with markdown' }),
    ).toBeInViewport();
  });

  test('shows the guidance on equations and on data attributes, with a way to reach each part', async ({
    page,
  }) => {
    await page.goto('/publish/guidance');
    await expectHydrated(page);

    const contents = page.getByRole('navigation', { name: 'Contents' });
    await contents.getByRole('link', { name: 'Equations and mathematical notation' }).click();
    await expect(page).toHaveURL('/publish/guidance#equations');
    await expect(
      page.getByRole('heading', { level: 2, name: 'Equations and mathematical notation' }),
    ).toBeInViewport();
    await expect(
      page.getByRole('heading', { level: 3, name: 'Example of an equation' }),
    ).toBeVisible();

    await contents.getByRole('link', { name: 'Time periods' }).click();
    await expect(page).toHaveURL('/publish/guidance#data-attributes-time-periods');
    await expect(page.getByRole('heading', { level: 3, name: 'Time periods' })).toBeInViewport();
    await expect(
      page.getByRole('heading', { level: 4, name: 'Rolling time periods' }),
    ).toBeVisible();
  });

  test('links a section page to its part of the guidance, which opens in a new tab', async ({
    page,
  }) => {
    await openSectionPage(page, {
      key: 'definition-and-rationale',
      taskName: 'Definition and rationale',
    });
    await expectHydrated(page);

    const [guidance] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: GUIDANCE_LINK }).click(),
    ]);

    await expect(guidance).toHaveURL('/publish/guidance#definition');
    await expect(
      guidance.getByRole('rowheader', { name: 'Definition', exact: true }),
    ).toBeInViewport();
    // The section page stays open in its own tab.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Definition and rationale' }),
    ).toBeVisible();
  });

  test('shows no hint on the Name page, which links to the guidance on names', async ({ page }) => {
    await page.goto('/publish/indicators/new');

    await expect(
      page.getByRole('heading', { level: 1, name: 'What is the name of the indicator?' }),
    ).toBeVisible();
    await expect(
      page.getByText('The name should be unique, descriptive and written in plain English.'),
    ).toHaveCount(0);
    await expect(page.getByRole('link', { name: GUIDANCE_LINK })).toHaveAttribute(
      'href',
      '/publish/guidance#name',
    );
  });

  test('puts the Related guidance link on How often will this indicator be updated? above the radios', async ({
    page,
  }) => {
    await openSectionPage(page, { key: 'update-frequency', taskName: 'Update frequency' });

    const heading = page.getByRole('heading', {
      level: 1,
      name: 'How often will this indicator be updated?',
    });
    const link = page.getByRole('link', { name: GUIDANCE_LINK });
    const firstRadio = page.getByRole('radio').first();
    await expect(link).toHaveAttribute('href', '/publish/guidance#update-frequency');
    await expectInOrder([heading, link, firstRadio]);
  });

  test('puts the Related guidance link on the Name page above the field', async ({ page }) => {
    await page.goto('/publish/indicators/new');

    await expectInOrder([
      page.getByRole('heading', { level: 1, name: 'What is the name of the indicator?' }),
      page.getByRole('link', { name: GUIDANCE_LINK }),
      page.getByLabel('What is the name of the indicator?'),
    ]);
  });

  test('shows the workflow diagrams', async ({ page }) => {
    await page.goto('/publish/guidance#review-process');

    for (const described of ['a new indicator', 'an update']) {
      const diagram = page.getByRole('img', {
        name: `Diagram of each status ${described} moves through and who moves it on.`,
      });
      await diagram.scrollIntoViewIfNeeded();
      // A diagram the browser could not load or decode has no natural width.
      await expect
        .poll(() => diagram.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
    }
  });

  for (const [linked, described, heading, section] of [
    ['new indicator', 'a new indicator', 'Review process for new indicators', 'review-process'],
    ['update', 'an update', 'Updating indicators', 'updating-indicators'],
  ] as const) {
    test(`opens the ${linked} diagram at the width of the window`, async ({ page }, testInfo) => {
      await page.goto(`/publish/guidance#${section}`);
      await page.getByRole('link', { name: `Open the ${linked} diagram at full size` }).click();

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      const diagram = page.getByRole('img', {
        name: `Diagram of each status ${described} moves through and who moves it on.`,
      });
      await expect
        .poll(() => diagram.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      // The diagram spans the window, less a margin each side, wider than the page's column.
      const box = await diagram.boundingBox();
      const windowWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(box?.width).toBeGreaterThan(windowWidth * 0.9);
      expect(box?.x).toBeGreaterThan(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThan(windowWidth);
      await expectNoAccessibilityViolations(page, testInfo);

      await page.getByRole('link', { name: 'Back to guidance' }).click();
      await expect(page).toHaveURL(new RegExp(`/publish/guidance#${section}$`));
    });
  }

  test('has a guidance link in the toolbar', async ({ page }) => {
    await page.goto('/dashboard');

    await page
      .getByRole('navigation', { name: 'Menu' })
      .getByRole('link', { name: 'Guidance', exact: true })
      .click();

    await expect(page).toHaveURL('/publish/guidance');
    await expect(page.getByRole('heading', { level: 1, name: 'Publisher guidance' })).toBeVisible();
  });

  test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
    await page.goto('/publish/guidance');
    await expect(page.getByRole('heading', { level: 1, name: 'Publisher guidance' })).toBeVisible();

    await expectNoAccessibilityViolations(page, testInfo);
  });
});

test.describe('as a reviewer who does not publish', () => {
  test.use({ storageState: IMRG_REVIEWER.storageState });

  test('offers the reviewer no guidance in the toolbar', async ({ page }) => {
    await page.goto('/dashboard');

    const navigation = page.getByRole('navigation', { name: 'Menu' });
    await expect(navigation.getByRole('link', { name: 'Account' })).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Guidance', exact: true })).toHaveCount(0);
  });

  test('turns the reviewer away from the reference data downloads', async ({ page }) => {
    const response = await page.goto('/publish/guidance/reference-data/sexes');

    await expect(page).toHaveURL('/access-denied');
    expect(response?.status()).toBe(403);
  });

  test('turns the reviewer away from the guidance', async ({ page }) => {
    const response = await page.goto('/publish/guidance');

    await expect(page).toHaveURL('/access-denied');
    expect(response?.status()).toBe(403);
  });
});
