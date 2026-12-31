import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { expectHydrated } from '../support/govuk-frontend.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

// Proof of life for public-web: the home page serves, and following it to /topics renders
// core data — the SSR path down to Postgres is live.
test('serves the home page and renders core-data topics', async ({ page }) => {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Find public health data' }),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Browse by topic', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Public health topics' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cancer', exact: true })).toBeVisible();
});

test('links the first card to geography search', async ({ page }) => {
  const card = page.getByRole('main').getByRole('listitem').first();
  await expect(card).toContainText('Browse data grouped by geographies');
  await card.getByRole('link', { name: 'Find data for a geography' }).click();
  await expect(page).toHaveURL(/\/geography$/);
});

test('moves focus to the new page heading when following a link', async ({ page }) => {
  await expectHydrated(page);

  await page.getByRole('link', { name: 'Browse by topic', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Public health topics' })).toBeFocused();
});

test('puts the ways to find data side by side on desktop and one under the other on mobile', async ({
  page,
}) => {
  // Only the cards, which have headings, not the bullet points further down the page. Role
  // locators skip hidden elements, so if the cards were hidden this would match nothing and the
  // guards below would fail, rather than the bullet points standing in for the cards.
  const cards = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 3 }) });
  // Measures the cards in one call, so their positions come from the same layout. When the
  // viewport narrows, GOV.UK Frontend collapses the service navigation behind a Menu button,
  // which moves the cards up. Two separate boundingBox() calls can land either side of that.
  const measureCards = () =>
    cards.evaluateAll((items) =>
      items.map((item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );

  await page.setViewportSize({ width: 1280, height: 900 });
  const [desktopGeo, desktopTopic, desktopFramework, desktopAll] = await measureCards();
  if (!desktopGeo || !desktopTopic || !desktopFramework || !desktopAll)
    throw new Error('four cards must be visible on desktop');
  expect(desktopTopic.x).toBeGreaterThan(desktopGeo.x + desktopGeo.width);
  expect(desktopTopic.y).toBeCloseTo(desktopGeo.y, 0);
  expect(desktopFramework.x).toBeCloseTo(desktopGeo.x, 0);
  expect(desktopFramework.y).toBeGreaterThanOrEqual(desktopGeo.y + desktopGeo.height);
  expect(desktopAll.x).toBeCloseTo(desktopTopic.x, 0);
  expect(desktopAll.y).toBeCloseTo(desktopFramework.y, 0);

  await page.setViewportSize({ width: 375, height: 800 });
  const [mobileGeo, mobileTopic, mobileFramework, mobileAll] = await measureCards();
  if (!mobileGeo || !mobileTopic || !mobileFramework || !mobileAll)
    throw new Error('four cards must be visible on mobile');
  expect(mobileTopic.y).toBeGreaterThanOrEqual(mobileGeo.y + mobileGeo.height);
  expect(mobileFramework.x).toBeCloseTo(mobileTopic.x, 0);
  expect(mobileFramework.y).toBeGreaterThanOrEqual(mobileTopic.y + mobileTopic.height);
  expect(mobileAll.y).toBeGreaterThanOrEqual(mobileFramework.y + mobileFramework.height);
  expect(mobileAll.x).toBeCloseTo(mobileTopic.x, 0);
  expect(mobileAll.y).toBeGreaterThanOrEqual(mobileTopic.y + mobileTopic.height);
});

test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
  await expectNoAccessibilityViolations(page, testInfo);
});

test('keeps the homepage and header at the prototype content width', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });

  await expect(page.locator('.govuk-template__container')).toHaveCSS('max-width', '1020px');
  await expect(page.locator('.govuk-template__container')).toHaveCSS('width', '1020px');
  await expect(page.locator('.govuk-header .govuk-width-container')).toHaveCSS('width', '1020px');
});

test('links the footer only to Contact, GDS, the Open Government Licence and Crown copyright', async ({
  page,
}) => {
  await expect(page.getByRole('contentinfo').getByRole('link')).toHaveText([
    'Contact',
    'Government Digital Service',
    'Open Government Licence v3.0',
    '© Crown copyright',
  ]);
});

test('opens frameworks and programmes from the homepage card', async ({ page }) => {
  await page.getByRole('link', { name: 'Browse by framework or programme', exact: true }).click();
  await expect(page).toHaveURL('/frameworks-and-programmes');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Frameworks and programmes' }),
  ).toBeVisible();
});
