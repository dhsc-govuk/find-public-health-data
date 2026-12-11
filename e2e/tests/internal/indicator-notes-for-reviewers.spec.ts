import { expect, type Page, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { assignReviewers } from '../support/assign-reviewers.ts';
import { submitNewIndicator } from '../support/complete-draft.ts';
import { createDraft, uniqueIndicatorName } from '../support/create-indicator.ts';
import { MORTALITY_ID } from '../support/indicator-page.ts';
import { ADMIN, IMRG_MANAGER, IMRG_REVIEWER, PUBLISHER } from '../support/sign-in.ts';
import { answerTo } from '../support/summary-list.ts';

// The sample answers a submitted indicator carries ask for 09:30 UK time on 1 April next year.
const PROPOSED = `Proposed publication date: 1 April ${new Date().getFullYear() + 1} at 9:30am`;

async function openOverview(page: Page, id: string) {
  await page.goto(`/dashboard/indicators/${id}`);
  await expect(page.getByRole('main').locator('p:has(.govuk-tag) + p')).toHaveText(PROPOSED);
}

/** Opens the tab and checks a few of a submitted indicator's sample answers in it. */
async function expectNotesForReviewers(page: Page) {
  await page.getByRole('tab', { name: 'Notes for IMRG review' }).click();

  await expect(
    page.getByRole('heading', { level: 2, name: 'Notes for IMRG review' }),
  ).toBeVisible();
  await expect(answerTo(page, 'How does the indicator vary?')).toHaveText('Little.');
  await expect(answerTo(page, 'Have there been any exclusions?')).toHaveText('No');
  await expect(
    answerTo(page, 'Have internal automation tools been used to create this indicator?'),
  ).toHaveText('No - Not supported for this data source.');
  await expect(answerTo(page, 'Sponsors or stakeholders')).toHaveText('Not provided');
  await expect(answerTo(page, 'Other comments')).toHaveText('None');
}

test.describe('as the publisher', () => {
  test.use({ storageState: PUBLISHER.storageState });

  test('shows the publisher what they submitted for the reviewers', async ({
    browser,
    page,
  }, testInfo) => {
    const id = await submitNewIndicator(browser, uniqueIndicatorName('notes'));

    await openOverview(page, id);
    await expect(page.getByRole('tab')).toHaveText(['Actions', 'History', 'Notes for IMRG review']);
    await expectNotesForReviewers(page);

    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('shows the Notes for IMRG review tab on a draft not yet answered', async ({ page }) => {
    const id = await createDraft(page, uniqueIndicatorName('notes'));

    await page.goto(`/dashboard/indicators/${id}`);
    await page.getByRole('tab', { name: 'Notes for IMRG review' }).click();

    await expect(answerTo(page, 'How does the indicator vary?')).toHaveText('[Not entered yet]');
  });

  test('keeps the Notes for IMRG review tab once the submission is withdrawn', async ({
    browser,
    page,
  }) => {
    const id = await submitNewIndicator(browser, uniqueIndicatorName('notes'));

    await openOverview(page, id);
    await page.getByRole('link', { name: 'Withdraw submission' }).click();
    await page.getByRole('button', { name: 'Withdraw submission' }).click();

    await expect(page).toHaveURL(`/dashboard/indicators/${id}`);
    await expectNotesForReviewers(page);
  });
});

test.describe('as an admin', () => {
  test.use({ storageState: ADMIN.storageState });

  test('shows the Notes for IMRG review tab on a live indicator with no draft', async ({
    page,
  }) => {
    await page.goto(`/dashboard/indicators/${MORTALITY_ID}`);
    await page.getByRole('tab', { name: 'Notes for IMRG review' }).click();

    await expect(
      page.getByRole('heading', { level: 2, name: 'Notes for IMRG review' }),
    ).toBeVisible();
    await expect(answerTo(page, 'How does the indicator vary?')).toBeVisible();
  });
});

test.describe('as the IMRG manager', () => {
  test.use({ storageState: IMRG_MANAGER.storageState });

  test('shows the IMRG manager the scheduled publication date and Notes for IMRG review tab', async ({
    browser,
    page,
  }) => {
    const id = await submitNewIndicator(browser, uniqueIndicatorName('notes'));

    await openOverview(page, id);
    await expectNotesForReviewers(page);
  });
});

test.describe('as an IMRG reviewer', () => {
  test.use({ storageState: IMRG_REVIEWER.storageState });

  test("shows the indicator's reviewers the scheduled publication date and Notes for IMRG review tab", async ({
    browser,
    page,
  }) => {
    const id = await submitNewIndicator(browser, uniqueIndicatorName('notes'));
    await assignReviewers(browser, id, [IMRG_REVIEWER.name]);

    await openOverview(page, id);
    await expectNotesForReviewers(page);
  });
});
