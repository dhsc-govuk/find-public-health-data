import { expect, type Page, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { createDraft, uniqueIndicatorName } from '../support/create-indicator.ts';
import { PUBLISHER } from '../support/sign-in.ts';

test.use({ storageState: PUBLISHER.storageState });

const YOUR_TEAMS = "Your teams' indicators";
const ALL_OTHER = 'All other indicators';

// Two years ahead, so the publishing date page accepts it whenever the suite runs.
const YEAR = new Date().getFullYear() + 2;

/** Answers the draft's publishing date task with 9:30am on the day given. */
async function enterPublishingDate(page: Page, id: string, day: number, month: number) {
  await page.goto(`/publish/indicators/${id}/publishing-date`);
  const date = page.getByRole('group', { name: 'Date' });
  await date.getByLabel('Day', { exact: true }).fill(String(day));
  await date.getByLabel('Month', { exact: true }).fill(String(month));
  await date.getByLabel('Year', { exact: true }).fill(String(YEAR));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/task-list$/);
}

/**
 * Three new drafts that share a word no other test uses: one due in March, one in February and
 * one with no date yet. Returns the word and the names in the order they were made.
 */
async function threeDrafts(page: Page, label: string) {
  const word = uniqueIndicatorName(label);
  const names = { march: `${word} march`, february: `${word} february`, none: `${word} none` };
  await enterPublishingDate(page, await createDraft(page, names.march), 2, 3);
  await enterPublishingDate(page, await createDraft(page, names.february), 3, 2);
  await createDraft(page, names.none);
  return { word, names };
}

function yourTeams(page: Page) {
  return page.getByRole('tabpanel', { name: YOUR_TEAMS });
}

function rowNames(page: Page) {
  return yourTeams(page).locator('tbody tr').getByRole('rowheader');
}

function sortLink(page: Page, heading: string) {
  return yourTeams(page).getByRole('columnheader', { name: heading }).getByRole('link');
}

async function openSearch(page: Page, word: string) {
  await page.goto(`/dashboard?search=${encodeURIComponent(word)}`);
}

test("shows each draft's publishing date, proposed, or that none is entered yet", async ({
  page,
}) => {
  const { word, names } = await threeDrafts(page, 'pubdate column');

  await openSearch(page, word);

  const dateOf = (name: string) =>
    yourTeams(page).getByRole('row').filter({ hasText: name }).getByRole('cell').nth(4);
  await expect(dateOf(names.march)).toHaveText(`2 March ${YEAR} (proposed)`);
  await expect(dateOf(names.february)).toHaveText(`3 February ${YEAR} (proposed)`);
  await expect(dateOf(names.none)).toHaveText('Not entered yet');
});

test('sorts by publishing date either way, with no date last both ways', async ({
  page,
}, testInfo) => {
  const { word, names } = await threeDrafts(page, 'pubdate sort');
  await openSearch(page, word);

  await sortLink(page, 'Publishing date').click();

  await expect(page).toHaveURL(/[?&]sort=pubdate(&|$)/);
  await expect(rowNames(page)).toHaveText([names.february, names.march, names.none]);
  await expect(
    yourTeams(page).getByRole('columnheader', { name: 'Publishing date' }),
  ).toHaveAttribute('aria-sort', 'ascending');
  await expectNoAccessibilityViolations(page, testInfo);

  await sortLink(page, 'Publishing date').click();

  await expect(page).toHaveURL(/[?&]sort=pubdate_desc(&|$)/);
  await expect(rowNames(page)).toHaveText([names.march, names.february, names.none]);
  await expect(
    yourTeams(page).getByRole('columnheader', { name: 'Publishing date' }),
  ).toHaveAttribute('aria-sort', 'descending');
});

test('sorts from the keyboard', async ({ page }) => {
  const { word, names } = await threeDrafts(page, 'keyboard sort');
  await openSearch(page, word);

  await sortLink(page, 'Indicator name').focus();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/[?&]sort=name(&|$)/);
  await expect(rowNames(page)).toHaveText([names.february, names.march, names.none]);
});

test('sorts each tab on its own', async ({ page }) => {
  await page.goto('/dashboard?sort=name_desc');

  await expect(
    yourTeams(page).getByRole('columnheader', { name: 'Indicator name' }),
  ).toHaveAttribute('aria-sort', 'descending');

  await page.getByRole('tab', { name: ALL_OTHER }).click();
  const others = page.getByRole('tabpanel', { name: ALL_OTHER });
  await expect(others.getByRole('columnheader', { name: 'Indicator name' })).toHaveAttribute(
    'aria-sort',
    'none',
  );

  await others.getByRole('columnheader', { name: 'Team' }).getByRole('link').click();

  await expect(page).toHaveURL(/[?&]sort=name_desc(&|$)/);
  await expect(page).toHaveURL(/[?&]other_sort=team(&|$)/);
  await expect(others.getByRole('columnheader', { name: 'Team' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
});

test('keeps the sort when searching', async ({ page }) => {
  const { word, names } = await threeDrafts(page, 'search sort');
  await page.goto('/dashboard?sort=name_desc');

  await page.getByRole('searchbox').fill(word);
  await page.getByRole('button', { name: 'Search' }).click();

  await expect(page).toHaveURL(/[?&]sort=name_desc(&|$)/);
  await expect(rowNames(page)).toHaveText([names.none, names.march, names.february]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  // Without JavaScript the lists are sections rather than tabs, and a search for the drafts'
  // word leaves only the publisher's own list with a table.
  test('sorts by a column from its heading', async ({ page }) => {
    const { word, names } = await threeDrafts(page, 'no js sort');
    await openSearch(page, word);
    const table = page.getByRole('table');

    await table.getByRole('columnheader', { name: 'Publishing date' }).getByRole('link').click();

    await expect(page).toHaveURL(/[?&]sort=pubdate(&|$)/);
    await expect(table.locator('tbody tr').getByRole('rowheader')).toHaveText([
      names.february,
      names.march,
      names.none,
    ]);
  });
});
