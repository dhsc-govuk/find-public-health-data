import { expect, type Page, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { createDraft, uniqueIndicatorName } from '../support/create-indicator.ts';
import { asUser } from '../support/review-response.ts';
import { taskRow } from '../support/section-page.ts';
import { PUBLISHER, SECOND_TEAM_A_PUBLISHER } from '../support/sign-in.ts';

// The publisher creates each draft, and their teammate does its QA check.
test.use({ storageState: PUBLISHER.storageState });

const QUESTION = 'Have you done a QA check for this indicator?';
const BY_CREATOR = 'You created this indicator, so a different team member must do the QA check';

function qaPath(id: string) {
  return `/publish/indicators/${id}/qa-confirmation`;
}

/** Saves the QA check page with the box ticked or not, which returns to the task list. */
async function saveQaCheck(page: Page, id: string, ticked: boolean) {
  await page.goto(qaPath(id));
  await page.getByLabel('Yes', { exact: true }).setChecked(ticked);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(`/publish/indicators/${id}/task-list`);
}

test('the Team QA check section has a "QA confirmation" task, which asks "Have you done a QA check for this indicator?" with one "Yes" box', async ({
  page,
}, testInfo) => {
  const id = await createDraft(page, uniqueIndicatorName('qa check page'));
  await page.goto(`/publish/indicators/${id}/task-list`);

  await expect(taskRow(page, 'QA confirmation')).toContainText('Incomplete');
  await taskRow(page, 'QA confirmation').getByRole('link').click();

  await expect(page).toHaveURL(qaPath(id));
  await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeVisible();
  await expect(
    page.getByText('You must be a different team member to the one who created this indicator'),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: QUESTION }).getByRole('checkbox')).toHaveCount(1);
  await expect(page.getByLabel('Yes', { exact: true })).not.toBeChecked();
  await expectNoAccessibilityViolations(page, testInfo);
});

test(`the publisher who created the indicator is told "${BY_CREATOR}"`, async ({
  page,
}, testInfo) => {
  const id = await createDraft(page, uniqueIndicatorName('qa check by creator'));
  await page.goto(qaPath(id));

  await page.getByLabel('Yes', { exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveTitle(new RegExp(`^Error: ${QUESTION.replace('?', '\\?')}`));
  await expect(page.getByRole('alert').getByRole('link', { name: BY_CREATOR })).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);

  await page.goto(`/publish/indicators/${id}/task-list`);
  await expect(taskRow(page, 'QA confirmation')).toContainText('Incomplete');
});

test('a teammate\'s tick reads "Completed" on the task list, and the creator sees it ticked', async ({
  browser,
  page,
}) => {
  const id = await createDraft(page, uniqueIndicatorName('qa check by teammate'));

  await asUser(browser, SECOND_TEAM_A_PUBLISHER, (teammate) => saveQaCheck(teammate, id, true));

  await page.goto(`/publish/indicators/${id}/task-list`);
  await expect(taskRow(page, 'QA confirmation')).toContainText('Completed');
  await page.goto(qaPath(id));
  await expect(page.getByLabel('Yes', { exact: true })).toBeChecked();
});

test('an unticked box saves the QA check as not done, which reads "Incomplete"', async ({
  browser,
  page,
}) => {
  const id = await createDraft(page, uniqueIndicatorName('qa check unticked'));
  await asUser(browser, SECOND_TEAM_A_PUBLISHER, (teammate) => saveQaCheck(teammate, id, true));

  await saveQaCheck(page, id, false);

  await expect(taskRow(page, 'QA confirmation')).toContainText('Incomplete');
});
