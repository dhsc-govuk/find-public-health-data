import { expect, type Page, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { expectErrorSummaryReady } from '../support/govuk-frontend.ts';
import { chooseOption } from '../support/select-autocomplete.ts';
import { ADMIN } from '../support/sign-in.ts';

// Every write here creates its own topic under a name, and so a slug, no other spec or run can
// hold, so the shared seeded database is only ever added to and the seeded topics stay as other
// specs expect. The topic's slug comes from its name.
function uniqueSlug() {
  return `e2e-${test.info().parallelIndex}-${Date.now().toString(36)}`;
}

const NEW_TOPIC_QUESTION = 'What is the name of the topic?';
const RENAME_QUESTION = 'Change topic name';
const OVERVIEW_URL = /\/manage\/topics\/[0-9a-f-]{36}$/;

async function createTopic(page: Page, title: string) {
  await page.goto('/manage/topics/new');
  await page.getByLabel(NEW_TOPIC_QUESTION).fill(title);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(OVERVIEW_URL);
  await expect(page.getByText('Topic created')).toBeVisible();
}

async function rename(page: Page, title: string) {
  await page.getByRole('link', { name: 'Rename topic' }).click();
  await expect(page.getByRole('heading', { level: 1, name: RENAME_QUESTION })).toBeVisible();
  await page.getByLabel(RENAME_QUESTION).fill(title);
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** Publishes the draft whose overview is open, so it has a public page. */
async function publish(page: Page) {
  await page.getByRole('button', { name: 'Publish topic' }).click();
  await expect(page.getByText('Topic published')).toBeVisible();
}

test.use({ storageState: ADMIN.storageState });

test.describe('the topic dashboard', () => {
  test('lists topics with who last edited them', async ({ page }) => {
    await page.goto('/manage/topics');
    await expect(page.getByRole('heading', { level: 1, name: 'Topics' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cancer', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add a topic' })).toBeVisible();
    for (const heading of ['Topic', 'Last edited', 'Last edited by', 'Status']) {
      await expect(page.getByRole('columnheader', { name: heading, exact: true })).toBeVisible();
    }
  });

  test("opens a topic's overview", async ({ page }) => {
    await page.goto('/manage/topics');
    await page.getByRole('link', { name: 'Cancer', exact: true }).click();

    await expect(page).toHaveURL(OVERVIEW_URL);
    await expect(page.getByRole('heading', { level: 1, name: 'Cancer' })).toBeVisible();
    await expect(page.getByText(/^Last edited .+ by .+/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'View live topic page' })).toHaveAttribute(
      'href',
      '/topics/cancer',
    );

    await page.getByRole('link', { name: 'Back to topics' }).click();
    await expect(page).toHaveURL('/manage/topics');
  });

  test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
    await page.goto('/manage/topics');
    await expectNoAccessibilityViolations(page, testInfo);
  });
});

test.describe('adding a topic', () => {
  test('has no WCAG 2.2 AA violations', async ({ page }, testInfo) => {
    await page.goto('/manage/topics/new');
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('rejects an empty name', async ({ page }) => {
    await page.goto('/manage/topics/new');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL('/manage/topics/new');
    await expect(page).toHaveTitle(/^Error: /);
    const summary = page.getByRole('alert');
    await expect(summary.getByRole('link')).toHaveText(['Enter the name of the topic']);

    await expectErrorSummaryReady(page);
    await summary.getByRole('link', { name: 'Enter the name of the topic' }).click();
    await expect(page.getByLabel(NEW_TOPIC_QUESTION)).toBeFocused();
  });

  test('rejects a name that would give no web address and keeps what was typed', async ({
    page,
  }) => {
    await page.goto('/manage/topics/new');
    await page.getByLabel(NEW_TOPIC_QUESTION).fill('???');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('alert')).toContainText(
      'Enter a name that includes letters or numbers',
    );
    await expect(page).toHaveTitle(/^Error: /);
    await expect(page.getByLabel(NEW_TOPIC_QUESTION)).toHaveValue('???');
  });

  test('rejects the name of a topic that already exists', async ({ page }) => {
    await page.goto('/manage/topics/new');
    await page.getByLabel(NEW_TOPIC_QUESTION).fill('Cancer');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL('/manage/topics/new');
    await expect(page.getByRole('alert')).toContainText(
      'Enter a different name, another topic has used this one',
    );
    await expect(page).toHaveTitle(/^Error: /);
    await expect(page.getByLabel(NEW_TOPIC_QUESTION)).toHaveValue('Cancer');
  });

  test('has no WCAG 2.2 AA violations when the submission is rejected', async ({
    page,
  }, testInfo) => {
    await page.goto('/manage/topics/new');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText('Enter the name of the topic');
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('creates the topic and lands on its overview, edited by the admin', async ({ page }) => {
    const slug = uniqueSlug();

    await createTopic(page, `Created ${slug}`);

    await expect(page.getByRole('heading', { level: 1, name: `Created ${slug}` })).toBeVisible();
    await expect(page.getByText(/^Last edited .+ by Riley Singh$/)).toBeVisible();
  });

  test('shows the confirmation once', async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Once ${slug}`);

    await page.reload();

    await expect(page.getByRole('heading', { level: 1, name: `Once ${slug}` })).toBeVisible();
    await expect(page.getByText('Topic created')).toHaveCount(0);
  });

  test('lists the new topic as a draft', async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Listed ${slug}`);

    await page.getByRole('link', { name: 'Back to topics' }).click();
    await expect(page).toHaveURL('/manage/topics');
    await expect(page.getByRole('row', { name: new RegExp(`Listed ${slug}`) })).toContainText(
      'Draft',
    );
  });
});

test.describe('renaming a topic', () => {
  test('saves the new name and reports it on the overview', async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Edit ${slug}`);
    const overviewUrl = page.url();

    await rename(page, `Edited ${slug}`);

    await expect(page).toHaveURL(overviewUrl);
    await expect(page.getByText('Topic renamed')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: `Edited ${slug}` })).toBeVisible();
  });

  test('reports a rename that changes nothing', async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Same ${slug}`);

    await page.getByRole('link', { name: 'Rename topic' }).click();
    await expect(page.getByLabel(RENAME_QUESTION)).toHaveValue(`Same ${slug}`);
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByText('No changes were made')).toBeVisible();
  });

  test('moves the public page and redirects its old address to it', async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Before ${slug}`);
    await publish(page);

    await rename(page, `After ${slug}`);
    await expect(page.getByText('Topic renamed')).toBeVisible();

    for (const path of [
      `/topics/after-${slug}`,
      `/topics/before-${slug}?tab-topic=data`,
      `/topics/AFTER-${slug}`,
    ]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(new RegExp(`/topics/after-${slug}(\\?|$)`));
      await expect(page.getByRole('heading', { level: 1, name: `After ${slug}` })).toBeVisible();
    }
    await expect(page).toHaveURL(`/topics/after-${slug}`);
  });

  test("keeps a renamed topic's old name from another topic", async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Kept ${slug}`);
    await rename(page, `Renamed ${slug}`);
    await expect(page.getByText('Topic renamed')).toBeVisible();

    await page.goto('/manage/topics/new');
    await page.getByLabel(NEW_TOPIC_QUESTION).fill(`Kept ${slug}`);
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL('/manage/topics/new');
    await expect(page.getByRole('alert')).toContainText(
      'Enter a different name, another topic has used this one',
    );
  });

  test('rejects the name of another topic', async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Clash ${slug}`);

    await rename(page, 'Cancer');

    await expect(page.getByRole('alert')).toContainText(
      'Enter a different name, another topic has used this one',
    );
    await expect(page).toHaveTitle(/^Error: /);
    await expect(page.getByLabel(RENAME_QUESTION)).toHaveValue('Cancer');
  });

  test('refuses a rename of a topic someone else changed since, keeping what was typed', async ({
    page,
  }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Shared ${slug}`);
    await page.getByRole('link', { name: 'Rename topic' }).click();
    // The URL is read once the rename page has loaded, not while the click is still navigating.
    await expect(page.getByRole('heading', { level: 1, name: RENAME_QUESTION })).toBeVisible();
    const renameUrl = page.url();

    const other = await page.context().newPage();
    await other.goto(renameUrl);
    await other.getByLabel(RENAME_QUESTION).fill(`Theirs ${slug}`);
    await other.getByRole('button', { name: 'Continue' }).click();
    await expect(other.getByText('Topic renamed')).toBeVisible();

    await page.getByLabel(RENAME_QUESTION).fill(`Mine ${slug}`);
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('alert')).toContainText(
      'Someone else has changed this topic since you opened this page.',
    );
    await expect(page.getByLabel(RENAME_QUESTION)).toHaveValue(`Mine ${slug}`);

    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByText('Topic renamed')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: `Mine ${slug}` })).toBeVisible();
  });

  test('answers a topic that does not exist with the not-found page', async ({ page }) => {
    for (const path of [
      '/manage/topics/not-an-id',
      '/manage/topics/00000000-0000-7000-8000-000000000000',
      '/manage/topics/00000000-0000-7000-8000-000000000000/rename',
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    }
  });

  test('has no WCAG 2.2 AA violations on the overview and rename pages', async ({
    page,
  }, testInfo) => {
    const slug = uniqueSlug();
    await createTopic(page, `Scan ${slug}`);
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: 'Rename topic' }).click();
    await expect(page.getByRole('heading', { level: 1, name: RENAME_QUESTION })).toBeVisible();
    await expectNoAccessibilityViolations(page, testInfo);
  });
});

const RETIRE_QUESTION = (title: string) => `Are you sure you want to retire the topic '${title}'?`;
const UNRETIRE_QUESTION = (title: string) =>
  `Are you sure you want to unretire the topic '${title}'?`;

/** Answers the retire or unretire question, which returns to the overview. */
async function answerStatusChange(page: Page, link: string, answer: string) {
  await page.getByRole('link', { name: link }).click();
  await page.getByLabel(answer).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(OVERVIEW_URL);
}

/**
 * The overview's status tag. Matched as the tag, not by its text: the text match finds the
 * innermost element, which is the tag's hidden "Topic status: " prefix without the status.
 */
function statusTag(page: Page) {
  return page.locator('.govuk-tag', { hasText: /^Topic status: / });
}

test.describe('publishing a topic', () => {
  test('starts a new topic as a draft, hidden from the public until it is published', async ({
    page,
  }) => {
    const slug = uniqueSlug();
    await createTopic(page, `Draft ${slug}`);
    const overviewUrl = page.url();

    await expect(statusTag(page)).toHaveText('Topic status: Draft');
    await expect(page.getByRole('link', { name: 'View live topic page' })).toHaveCount(0);
    expect((await page.goto(`/topics/draft-${slug}`))?.status()).toBe(404);

    await page.goto(overviewUrl);
    await page.getByRole('button', { name: 'Publish topic' }).click();

    await expect(page).toHaveURL(overviewUrl);
    await expect(page.getByText('Topic published')).toBeVisible();
    await expect(statusTag(page)).toHaveText('Topic status: Live');
    await expect(page.getByRole('button', { name: 'Publish topic' })).toHaveCount(0);

    await page.getByRole('link', { name: 'View live topic page' }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Draft ${slug}` })).toBeVisible();
  });

  test('has no WCAG 2.2 AA violations on a draft overview', async ({ page }, testInfo) => {
    await createTopic(page, `Scan draft ${uniqueSlug()}`);
    await expectNoAccessibilityViolations(page, testInfo);
  });
});

test.describe('retiring a topic', () => {
  test('retires a live topic, hiding its public page, and unretires it', async ({ page }) => {
    const slug = uniqueSlug();
    const title = `Retire ${slug}`;
    await createTopic(page, title);
    await publish(page);
    const overviewUrl = page.url();

    await page.getByRole('link', { name: 'Retire topic' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: RETIRE_QUESTION(title) }),
    ).toBeVisible();
    await page.getByLabel('Yes, retire').check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(overviewUrl);
    await expect(page.getByText('Topic retired')).toBeVisible();
    await expect(statusTag(page)).toHaveText('Topic status: Retired');
    await expect(page.getByRole('link', { name: 'View live topic page' })).toHaveCount(0);
    expect((await page.goto(`/topics/retire-${slug}`))?.status()).toBe(404);

    await page.goto(overviewUrl);
    await page.getByRole('link', { name: 'Unretire topic' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: UNRETIRE_QUESTION(title) }),
    ).toBeVisible();
    await page.getByLabel('Yes, unretire').check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByText('Topic unretired')).toBeVisible();
    await expect(statusTag(page)).toHaveText('Topic status: Live');
    await page.goto(`/topics/retire-${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  });

  test('keeps the topic live on No', async ({ page }) => {
    await createTopic(page, `Not retired ${uniqueSlug()}`);
    await publish(page);

    await answerStatusChange(page, 'Retire topic', 'No, do not retire');

    await expect(statusTag(page)).toHaveText('Topic status: Live');
    await expect(page.getByText('Topic retired')).toHaveCount(0);
  });

  test('lists the topic as retired on the dashboard', async ({ page }) => {
    const title = `Listed retired ${uniqueSlug()}`;
    await createTopic(page, title);
    await publish(page);
    await answerStatusChange(page, 'Retire topic', 'Yes, retire');

    await page.goto('/manage/topics');
    await expect(page.getByRole('row', { name: new RegExp(title) })).toContainText('Retired');
  });

  test('has no WCAG 2.2 AA violations on the question, unanswered', async ({ page }, testInfo) => {
    await createTopic(page, `Scan retire ${uniqueSlug()}`);
    await publish(page);
    await page.getByRole('link', { name: 'Retire topic' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expectErrorSummaryReady(page);
    await expect(page.getByRole('alert')).toContainText(
      'Select whether you want to retire this topic',
    );
    await expect(page).toHaveTitle(/^Error: /);
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('has no WCAG 2.2 AA violations on a retired overview and the unretire question', async ({
    page,
  }, testInfo) => {
    const title = `Scan unretire ${uniqueSlug()}`;
    await createTopic(page, title);
    await publish(page);
    await answerStatusChange(page, 'Retire topic', 'Yes, retire');
    await expect(statusTag(page)).toHaveText('Topic status: Retired');
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: 'Unretire topic' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: UNRETIRE_QUESTION(title) }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, testInfo);
  });
});

const NEW_SUBTOPIC_QUESTION = 'What is the name of the sub-topic?';
const RENAME_SUBTOPIC_QUESTION = 'Change sub-topic name';
const SUBTOPICS_TAB_URL = /\/manage\/topics\/[0-9a-f-]{36}\?tab=subtopics$/;

/** Adds a sub-topic from the topic's overview and returns to its Sub-topics tab. */
async function addSubtopic(page: Page, title: string) {
  await page.getByRole('tab', { name: 'Sub-topics' }).click();
  await page.getByRole('link', { name: 'Add a sub-topic' }).click();
  await expect(page.getByRole('heading', { level: 1, name: NEW_SUBTOPIC_QUESTION })).toBeVisible();
  await page.getByLabel(NEW_SUBTOPIC_QUESTION).fill(title);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(SUBTOPICS_TAB_URL);
  await expect(page.getByText('Sub-topic added')).toBeVisible();
}

function subtopicsTable(page: Page) {
  return page.getByRole('table', { name: 'Sub-topics, by name' });
}

test.describe("a topic's sub-topics", () => {
  test('says a new topic has none yet', async ({ page }) => {
    await createTopic(page, `Empty ${uniqueSlug()}`);

    await page.getByRole('tab', { name: 'Sub-topics' }).click();

    await expect(page.getByText('This topic has no sub-topics yet.')).toBeVisible();
    await expect(subtopicsTable(page)).toHaveCount(0);
  });

  test('adds a sub-topic and lists it on the Sub-topics tab', async ({ page }) => {
    await createTopic(page, `Parent ${uniqueSlug()}`);

    await addSubtopic(page, 'First sub-topic');

    await expect(subtopicsTable(page)).toContainText('First sub-topic');
    await expect(page.getByRole('link', { name: 'Edit First sub-topic' })).toBeVisible();
  });

  test('rejects an empty name and a name the topic already has', async ({ page }) => {
    await createTopic(page, `Clashing ${uniqueSlug()}`);
    await addSubtopic(page, 'Only once');
    await page.getByRole('link', { name: 'Add a sub-topic' }).click();

    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText('Enter the name of the sub-topic');
    await expect(page).toHaveTitle(/^Error: /);

    await page.getByLabel(NEW_SUBTOPIC_QUESTION).fill('Only once');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Enter a different name, this topic has a sub-topic called that',
    );
    await expect(page.getByLabel(NEW_SUBTOPIC_QUESTION)).toHaveValue('Only once');
  });

  test('renames a sub-topic', async ({ page }) => {
    await createTopic(page, `Renaming ${uniqueSlug()}`);
    await addSubtopic(page, 'Old name');

    await page.getByRole('link', { name: 'Edit Old name' }).click();
    await expect(page.getByLabel(RENAME_SUBTOPIC_QUESTION)).toHaveValue('Old name');
    await page.getByLabel(RENAME_SUBTOPIC_QUESTION).fill('New name');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(SUBTOPICS_TAB_URL);
    await expect(page.getByText('Sub-topic renamed')).toBeVisible();
    await expect(subtopicsTable(page)).toContainText('New name');
    await expect(subtopicsTable(page)).not.toContainText('Old name');
  });

  test('asks before removing a sub-topic, and keeps it on No', async ({ page }) => {
    await createTopic(page, `Removing ${uniqueSlug()}`);
    await addSubtopic(page, 'Going');
    const question = "Are you sure you want to remove the sub-topic 'Going'?";

    await page.getByRole('link', { name: 'Remove Going' }).click();
    await expect(page.getByRole('heading', { level: 1, name: question })).toBeVisible();

    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Select whether you want to remove this sub-topic',
    );
    await expect(page).toHaveTitle(/^Error: /);

    await page.getByLabel('No, do not remove').check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(SUBTOPICS_TAB_URL);
    await expect(subtopicsTable(page)).toContainText('Going');

    await page.getByRole('link', { name: 'Remove Going' }).click();
    await page.getByLabel('Yes, remove').check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(SUBTOPICS_TAB_URL);
    await expect(page.getByText('Sub-topic removed')).toBeVisible();
    await expect(page.getByText('This topic has no sub-topics yet.')).toBeVisible();
  });

  test('answers a sub-topic the topic does not have with the not-found page', async ({ page }) => {
    await createTopic(page, `Missing ${uniqueSlug()}`);
    const overviewUrl = page.url();

    for (const path of [
      `${overviewUrl}/subtopics/00000000-0000-7000-8000-000000000000/rename`,
      `${overviewUrl}/subtopics/not-an-id/remove`,
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    }
  });

  test('has no WCAG 2.2 AA violations on the tab, add, rename and remove pages', async ({
    page,
  }, testInfo) => {
    await createTopic(page, `Scan subtopics ${uniqueSlug()}`);
    await addSubtopic(page, 'Scanned');
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: 'Add a sub-topic' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText('Enter the name of the sub-topic');
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await page.getByRole('link', { name: 'Edit Scanned' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: RENAME_SUBTOPIC_QUESTION }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await page.getByRole('link', { name: 'Remove Scanned' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText('Select whether');
    await expectNoAccessibilityViolations(page, testInfo);
  });
});

// The one published seed indicator no other spec reads. Tagging it writes to its published version,
// so each test tags it to a topic of its own, left unpublished so no public page shows the link,
// and untags it before it ends.
const TAGGED = 'Population vaccination coverage: MMR for one dose (2 years old)';
const TAG_QUESTION = (title: string) => `Select indicators to tag to '${title}'`;
const UNTAG_QUESTION = `Do you want to untag '${TAGGED}' from this topic?`;
const INDICATORS_TAB_URL = /\/manage\/topics\/[0-9a-f-]{36}\?tab=indicators$/;

function indicatorsTable(page: Page) {
  return page.getByRole('table', {
    name: 'Indicators tagged to this topic, highlighted first, then by name',
  });
}

/** Untags `TAGGED` from the topic whose Indicators tab is open, and checks the tab is empty. */
async function untag(page: Page) {
  await page.getByRole('link', { name: `Untag ${TAGGED}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: UNTAG_QUESTION })).toBeVisible();
  await page.getByLabel('Yes', { exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(INDICATORS_TAB_URL);
  await expect(page.getByText('Indicator untagged')).toBeVisible();
  await expect(page.getByText('No indicators tagged to this topic yet')).toBeVisible();
}

test.describe("a topic's indicators", () => {
  test('says a new topic has none yet', async ({ page }) => {
    await createTopic(page, `No indicators ${uniqueSlug()}`);

    await page.getByRole('tab', { name: 'Indicators' }).click();

    await expect(page.getByText('No indicators tagged to this topic yet')).toBeVisible();
    await expect(indicatorsTable(page)).toHaveCount(0);
  });

  test('tags an indicator under a sub-topic, finds it by search, and untags it', async ({
    page,
  }) => {
    const title = `Tagging ${uniqueSlug()}`;
    await createTopic(page, title);
    await addSubtopic(page, 'Vaccination');
    await page.getByRole('tab', { name: 'Indicators' }).click();
    await page.getByRole('link', { name: 'Tag indicators' }).click();
    await expect(page.getByRole('heading', { level: 1, name: TAG_QUESTION(title) })).toBeVisible();

    await chooseOption(page, 'Add an indicator', TAGGED);
    await page.getByLabel('Select a sub-topic').selectOption({ label: 'Vaccination' });
    await page.getByRole('button', { name: 'Add indicator' }).click();
    const added = page.getByRole('table', { name: 'Indicators to tag' });
    await expect(added).toContainText(TAGGED);
    await expect(added).toContainText('Vaccination');
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();

    await expect(page).toHaveURL(INDICATORS_TAB_URL);
    await expect(page.getByText('Indicator tagged')).toBeVisible();
    await expect(indicatorsTable(page)).toContainText(TAGGED);

    const search = page.getByRole('searchbox', { name: 'Search indicators by name' });
    await search.fill('vaccination mmr');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(indicatorsTable(page)).toContainText(TAGGED);
    await search.fill('no indicator is called this');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('No indicators match your search')).toBeVisible();
    await search.fill('');
    await page.getByRole('button', { name: 'Search' }).click();

    await untag(page);
  });

  test('keeps the indicator tagged on No', async ({ page }) => {
    await createTopic(page, `Keep tagged ${uniqueSlug()}`);
    await page.getByRole('tab', { name: 'Indicators' }).click();
    await page.getByRole('link', { name: 'Tag indicators' }).click();
    await chooseOption(page, 'Add an indicator', TAGGED);
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await expect(page.getByText('Indicator tagged')).toBeVisible();

    await page.getByRole('link', { name: `Untag ${TAGGED}` }).click();
    await page.getByLabel('No', { exact: true }).check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(INDICATORS_TAB_URL);
    await expect(indicatorsTable(page)).toContainText(TAGGED);

    await untag(page);
  });

  test('highlights an indicator and stops highlighting it', async ({ page }, testInfo) => {
    await createTopic(page, `Highlighting ${uniqueSlug()}`);
    await page.getByRole('tab', { name: 'Indicators' }).click();
    await page.getByRole('link', { name: 'Tag indicators' }).click();
    await chooseOption(page, 'Add an indicator', TAGGED);
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await expect(page.getByText('Indicator tagged')).toBeVisible();
    const row = indicatorsTable(page).getByRole('row').filter({ hasText: TAGGED });
    await expect(row.getByRole('cell', { name: 'No', exact: true })).toBeVisible();

    await page.getByRole('link', { name: `Highlight ${TAGGED}`, exact: true }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: `Do you want to highlight '${TAGGED}'?` }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText('Select yes or no');
    await expectErrorSummaryReady(page);
    await expectNoAccessibilityViolations(page, testInfo);
    await page.getByLabel('Yes', { exact: true }).check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(INDICATORS_TAB_URL);
    await expect(page.getByText('Indicator highlighted')).toBeVisible();
    await expect(row.getByRole('cell', { name: 'Yes', exact: true })).toBeVisible();

    await page.getByRole('link', { name: `Unhighlight ${TAGGED}`, exact: true }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: `Do you want to unhighlight '${TAGGED}'?` }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, testInfo);
    await page.getByLabel('Yes', { exact: true }).check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByText('Indicator unhighlighted')).toBeVisible();
    await expect(
      page.getByRole('link', { name: `Highlight ${TAGGED}`, exact: true }),
    ).toBeVisible();
    await expect(row.getByRole('cell', { name: 'No', exact: true })).toBeVisible();

    await untag(page);
  });

  test('has no WCAG 2.2 AA violations on the tab, tag and untag pages', async ({
    page,
  }, testInfo) => {
    const title = `Scan indicators ${uniqueSlug()}`;
    await createTopic(page, title);
    await addSubtopic(page, 'Scanned');
    await page.getByRole('tab', { name: 'Indicators' }).click();
    await page.getByRole('link', { name: 'Tag indicators' }).click();
    await expect(page.getByRole('heading', { level: 1, name: TAG_QUESTION(title) })).toBeVisible();
    await expectNoAccessibilityViolations(page, testInfo);

    await chooseOption(page, 'Add an indicator', TAGGED);
    await page.getByRole('button', { name: 'Add indicator' }).click();
    await expect(page.getByRole('alert')).toContainText('Select a sub-topic, or No sub-topic');
    await expectErrorSummaryReady(page);
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByLabel('Select a sub-topic').selectOption({ label: 'No sub-topic' });
    await page.getByRole('button', { name: 'Add indicator' }).click();
    await expect(page.getByRole('table', { name: 'Indicators to tag' })).toContainText(TAGGED);
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();
    await expect(indicatorsTable(page)).toContainText(TAGGED);
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: `Untag ${TAGGED}` }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toContainText('Select yes or no');
    await expectErrorSummaryReady(page);
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await untag(page);
  });
});

const PAGE_CONTENT_TAB_URL = /\/manage\/topics\/[0-9a-f-]{36}\?tab=page-content$/;

function pageContentTable(page: Page) {
  return page.getByRole('table', { name: 'Page content' });
}

/** Saves `text` as the field's content from the Page content tab of the open overview. */
async function editPageContent(page: Page, label: string, text: string) {
  await page.getByRole('link', { name: `Edit ${label}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible();
  await page.getByLabel(label).fill(text);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(PAGE_CONTENT_TAB_URL);
}

test.describe("a topic's page content", () => {
  test('says a new topic has none yet', async ({ page }) => {
    await createTopic(page, `No content ${uniqueSlug()}`);

    await page.getByRole('tab', { name: 'Page content' }).click();

    const table = pageContentTable(page);
    await expect(table.getByRole('rowheader')).toHaveText([
      'Overview summary',
      'Official statistics releases',
      'Reports',
      'Regional and local information',
      'Other information',
    ]);
    await expect(table.getByText('No content added')).toHaveCount(5);
  });

  test('saves Markdown, shows it as the public page will, and clears it', async ({ page }) => {
    await createTopic(page, `Content ${uniqueSlug()}`);
    await page.getByRole('tab', { name: 'Page content' }).click();

    await editPageContent(
      page,
      'Overview summary',
      'Read [the guidance](https://www.gov.uk/guidance).\n\n- First point\n- Second point',
    );

    await expect(page.getByText('Page content updated')).toBeVisible();
    const summary = pageContentTable(page).getByRole('row', { name: /^Overview summary/ });
    await expect(summary.getByRole('link', { name: 'the guidance' })).toHaveAttribute(
      'href',
      'https://www.gov.uk/guidance',
    );
    await expect(summary.getByRole('listitem')).toHaveText(['First point', 'Second point']);

    await editPageContent(page, 'Overview summary', '');

    await expect(page.getByText('Page content updated')).toBeVisible();
    await expect(summary.getByText('No content added')).toBeVisible();
  });

  test('reports a save that changes nothing', async ({ page }) => {
    await createTopic(page, `Unchanged content ${uniqueSlug()}`);
    await page.getByRole('tab', { name: 'Page content' }).click();

    await editPageContent(page, 'Reports', '');

    await expect(page.getByText('No changes were made')).toBeVisible();
  });

  test('rejects content that is too long, keeping what was typed', async ({ page }) => {
    await createTopic(page, `Long content ${uniqueSlug()}`);
    await page.getByRole('tab', { name: 'Page content' }).click();
    const typed = 'a'.repeat(10_001);

    await page.getByRole('link', { name: 'Edit Reports' }).click();
    await page.getByLabel('Reports').fill(typed);
    await page.getByRole('button', { name: 'Save' }).click();

    await expectErrorSummaryReady(page);
    await expect(page.getByRole('alert')).toContainText(
      'Reports must be 10,000 characters or fewer',
    );
    await expect(page.getByLabel('Reports')).toHaveValue(typed);
  });

  test('returns to the tab on Cancel and from the back link', async ({ page }) => {
    await createTopic(page, `Cancelled content ${uniqueSlug()}`);
    await page.getByRole('tab', { name: 'Page content' }).click();

    await page.getByRole('link', { name: 'Edit Reports' }).click();
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(PAGE_CONTENT_TAB_URL);

    await page.getByRole('link', { name: 'Edit Reports' }).click();
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(PAGE_CONTENT_TAB_URL);
  });

  test('answers a field the topic does not have with the not-found page', async ({ page }) => {
    await createTopic(page, `Unknown field ${uniqueSlug()}`);

    await page.goto(`${new URL(page.url()).pathname}/page-content/description`);

    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });

  test('has no WCAG 2.2 AA violations on the tab and the edit page, unanswered and rejected', async ({
    page,
  }, testInfo) => {
    await createTopic(page, `Scan content ${uniqueSlug()}`);
    await page.getByRole('tab', { name: 'Page content' }).click();
    await editPageContent(page, 'Reports', '- [A report](https://www.gov.uk/a-report)');
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('link', { name: 'Edit Reports' }).click();
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByLabel('Reports').fill('a'.repeat(11_000));
    await page.getByRole('button', { name: 'Save' }).click();
    await expectErrorSummaryReady(page);
    await expectNoAccessibilityViolations(page, testInfo);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('creates, renames, publishes and retires a topic', async ({ page }) => {
    const slug = uniqueSlug();
    await createTopic(page, `No script ${slug}`);

    await rename(page, `Renamed no script ${slug}`);

    await expect(page.getByText('Topic renamed')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: `Renamed no script ${slug}` }),
    ).toBeVisible();

    await publish(page);
    await expect(statusTag(page)).toHaveText('Topic status: Live');

    await answerStatusChange(page, 'Retire topic', 'Yes, retire');
    await expect(page.getByText('Topic retired')).toBeVisible();
    await expect(statusTag(page)).toHaveText('Topic status: Retired');
  });

  test('adds, renames and removes a sub-topic', async ({ page }) => {
    await createTopic(page, `No script parent ${uniqueSlug()}`);

    // Without JavaScript the tabs are a list of links to sections of one page.
    await page.getByRole('link', { name: 'Add a sub-topic' }).click();
    await page.getByLabel(NEW_SUBTOPIC_QUESTION).fill('Plain');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Sub-topic added')).toBeVisible();

    await page.getByRole('link', { name: 'Edit Plain' }).click();
    await page.getByLabel(RENAME_SUBTOPIC_QUESTION).fill('Plainer');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Sub-topic renamed')).toBeVisible();

    await page.getByRole('link', { name: 'Remove Plainer' }).click();
    await page.getByLabel('Yes, remove').check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Sub-topic removed')).toBeVisible();
    await expect(page.getByText('This topic has no sub-topics yet.')).toBeVisible();
  });

  test('tags and untags an indicator', async ({ page }) => {
    await createTopic(page, `No script tagging ${uniqueSlug()}`);

    await page.getByRole('link', { name: 'Tag indicators' }).click();
    await page.getByLabel('Add an indicator').selectOption({ label: TAGGED });
    await page.getByRole('button', { name: 'Add indicator' }).click();
    await expect(page.getByRole('table', { name: 'Indicators to tag' })).toContainText(TAGGED);
    await page.getByRole('button', { name: 'Continue', exact: true }).last().click();

    await expect(page.getByText('Indicator tagged')).toBeVisible();
    await expect(indicatorsTable(page)).toContainText(TAGGED);

    await untag(page);
  });

  test("edits a topic's page content", async ({ page }) => {
    await createTopic(page, `No script content ${uniqueSlug()}`);

    await page.getByRole('link', { name: 'Edit Other information' }).click();
    await page.getByLabel('Other information').fill('Some other information.');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect(page).toHaveURL(PAGE_CONTENT_TAB_URL);
    await expect(page.getByText('Page content updated')).toBeVisible();
    await expect(
      pageContentTable(page).getByRole('row', { name: /^Other information/ }),
    ).toContainText('Some other information.');
  });
});
