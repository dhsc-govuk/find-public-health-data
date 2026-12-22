import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { createDraft, uniqueIndicatorName } from '../support/create-indicator.ts';
import { PUBLISHER } from '../support/sign-in.ts';

// The page asks about an update to a live indicator, which only publication gives, so its journey
// is in the publishing project's indicator-update.spec.ts. This covers what it answers otherwise.
test.use({ storageState: PUBLISHER.storageState });

test('sends the publisher of a new indicator to the upload page, as it has no data to update', async ({
  page,
}, testInfo) => {
  const id = await createDraft(page, uniqueIndicatorName('no data to update'));

  await page.goto(`/publish/indicators/${id}/data-table/update`);

  await expect(page).toHaveURL(`/publish/indicators/${id}/data-table`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Upload indicator data table' }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});
