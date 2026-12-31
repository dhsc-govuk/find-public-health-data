import { expect, type Page, test } from '@playwright/test';

import { expectNoAccessibilityViolations } from '../support/accessibility.ts';
import { addReviewer, assignReviewers } from '../support/assign-reviewers.ts';
import { confirmQaCheck } from '../support/complete-draft.ts';
import { expectErrorSummaryReady, expectHydrated } from '../support/govuk-frontend.ts';
import { historyEntries, historyToday, openHistory } from '../support/history.ts';
import {
  MORTALITY_NAME,
  MORTALITY_SHORT_ID,
  openIndicatorPage,
} from '../support/indicator-page.ts';
import { addInviteeAccess } from '../support/private-beta.ts';
import {
  confirmPublicationAt,
  MINUTE,
  nextPublicationTime,
  publicIndicatorUrl,
  publishedIndicator,
  waitForPublication,
} from '../support/published-indicator.ts';
import { asUser } from '../support/review-response.ts';
import {
  ADMIN,
  IMRG_MANAGER,
  IMRG_REVIEWER,
  PUBLISHER,
  SECOND_TEAM_A_PUBLISHER,
} from '../support/sign-in.ts';
import { answerTo } from '../support/summary-list.ts';
import { ukDateInDays } from '../support/uk-date-time.ts';

// Only a publication gives a publisher a live indicator of their own, so the tests share one and
// run in order: the first starts its update, and the rest work on it. A second live indicator,
// published alongside, takes the core team's request for revisions, which no later step undoes.
// A third goes through IMRG review. A fourth is renamed by an update that is then published.
test.describe.configure({ mode: 'serial' });
test.use({ storageState: PUBLISHER.storageState });

let indicator: { id: string; name: string };
let sentBack: { id: string; name: string };
let reviewed: { id: string; name: string };
let renamed: { id: string; name: string };

test.beforeAll(async ({ browser }) => {
  // Approving the indicators and waiting for the worker to publish them takes up to three minutes.
  test.setTimeout(4 * MINUTE);
  [indicator, sentBack, reviewed, renamed] = await Promise.all([
    publishedIndicator(browser, 'update'),
    publishedIndicator(browser, 'update sent back'),
    publishedIndicator(browser, 'update reviewed'),
    publishedIndicator(browser, 'update renamed'),
  ]);
});

function overviewPath(id = indicator.id) {
  return `/dashboard/indicators/${id}`;
}

function taskListPath(id = indicator.id) {
  return `/publish/indicators/${id}/task-list`;
}

function statusTags(page: Page) {
  return page.getByRole('main').locator('h1 ~ p .govuk-tag');
}

/** The status beside a task on the task list, found by its title whether or not it links. */
function taskStatus(page: Page, title: string) {
  return page
    .locator('.govuk-task-list__item')
    .filter({ has: page.getByText(title, { exact: true }) })
    .locator('.govuk-task-list__status');
}

// The rationale the update gives, one word changed from the sample one it was published with.
const UPDATED_RATIONALE = 'A revised rationale.';

/** Saves the polarity page with the answer given, which returns to the task list. */
async function savePolarity(page: Page, answer: string, id = indicator.id) {
  await page.goto(`/publish/indicators/${id}/polarity`);
  await page.getByLabel(answer, { exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath(id));
}

const RESEARCH_LINKS_TITLE = 'Do you have a GOV.UK research and statistics link to add?';
const RESEARCH_LINKS_TASK = 'GOV.UK research and statistics link';
// The link the sample answers give, which every indicator published in these tests has.
const SAMPLE_LINK = {
  url: 'https://www.gov.uk/search/research-and-statistics',
  text: 'Sample research and statistics release',
};
const UPDATE_LINK = {
  url: 'https://www.gov.uk/government/statistics/profile-update-january-2027',
  text: 'Profile update: January 2027',
};

function researchLinksPath(id = indicator.id) {
  return `/publish/indicators/${id}/research-and-statistics-links`;
}

function hasResearchLink(page: Page, answer: 'Yes' | 'No') {
  return page
    .getByRole('group', { name: RESEARCH_LINKS_TITLE, exact: true })
    .getByLabel(answer, { exact: true });
}

/** Saves the research and statistics link page with a link added, which returns to the task list. */
async function addResearchLink(page: Page, link: { url: string; text: string }, id = indicator.id) {
  await page.goto(researchLinksPath(id));
  await hasResearchLink(page, 'Yes').check();
  await page.getByLabel('Enter URL').fill(link.url);
  await page.getByLabel('Enter link text').fill(link.text);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath(id));
}

/**
 * Starts an update of the live indicator as the publisher, changes its polarity, its name and its
 * research and statistics links when given them, gives it a publishing date and a summary, has a
 * teammate do the QA check, and submits it for review.
 */
async function submitUpdate(
  page: Page,
  id: string,
  { rename, link }: { rename?: string; link?: { url: string; text: string } } = {},
) {
  await page.goto(overviewPath(id));
  await page.getByRole('button', { name: 'Update indicator' }).click();
  if (link !== undefined) await addResearchLink(page, link, id);
  if (rename !== undefined) {
    await page.goto(`/publish/indicators/${id}/name`);
    await page.getByLabel('What is the name of the indicator?').fill(rename);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(taskListPath(id));
  }
  await savePolarity(page, 'Higher is better', id);
  await page.goto(`/publish/indicators/${id}/update-summary`);
  await page
    .getByLabel('Update summary for consumer-facing indicator history')
    .fill('Polarity corrected to higher is better.');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.goto(`/publish/indicators/${id}/publishing-date`);
  const date = page.getByRole('group', { name: 'Date' });
  await date.getByLabel('Day', { exact: true }).fill('1');
  await date.getByLabel('Month', { exact: true }).fill('4');
  await date.getByLabel('Year', { exact: true }).fill(String(new Date().getFullYear() + 2));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath(id));
  await confirmQaCheck(page, id, SECOND_TEAM_A_PUBLISHER);
  await page.goto(taskListPath(id));
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page).toHaveURL(overviewPath(id));
}

const REPLY = 'Response to revisions or clarifications';

/** A task's item on the task list, found by the link to its page. */
function taskRow(page: Page, title: string) {
  return page
    .locator('.govuk-task-list__item')
    .filter({ has: page.getByRole('link', { name: title, exact: true }) });
}

/** Writes the publisher's response to the round, which returns to the task list. */
async function writeReply(page: Page, id: string, text: string) {
  await page.goto(`/publish/indicators/${id}/revision-response`);
  await page.getByRole('textbox', { name: REPLY }).fill(text);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath(id));
}

/** Chooses an answer on "What should happen to this update?" from the update's overview. */
async function decide(page: Page, id: string, decision: string) {
  await page.goto(overviewPath(id));
  await page.getByRole('button', { name: 'Confirm update decision' }).click();
  await page.getByLabel(decision, { exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('a live indicator with no draft gets "Update indicator", which opens a draft and goes to the update task list', async ({
  page,
}, testInfo) => {
  await page.goto(overviewPath());
  await expect(statusTags(page)).toHaveText([
    'Indicator status: Live indicator',
    'Publishing status: Published',
  ]);
  await expectNoAccessibilityViolations(page, testInfo);

  await page.getByRole('button', { name: 'Update indicator' }).click();

  await expect(page).toHaveURL(taskListPath());
  await expect(page.getByRole('heading', { level: 1, name: indicator.name })).toBeVisible();
});

test('discarding the update leaves the live indicator as it was, with no update in its history, and another can be started', async ({
  page,
}, testInfo) => {
  await savePolarity(page, 'Higher is better');
  const copy = await page.context().newPage();
  await copy.goto(`/publish/indicators/${indicator.id}/discard-draft`);
  await page.goto(overviewPath());
  await page.getByRole('link', { name: 'Discard draft' }).click();
  await expect(
    page.getByText(
      'The changes in this draft will be deleted. The live indicator will stay as it is. You cannot undo this.',
    ),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
  await page.getByRole('button', { name: 'Discard draft' }).click();

  await expect(page).toHaveURL(overviewPath());
  await expect(page.getByRole('alert', { name: 'Success' })).toContainText(
    'Draft discarded. The live indicator has not changed.',
  );
  await expect(statusTags(page)).toHaveText([
    'Indicator status: Live indicator',
    'Publishing status: Published',
  ]);
  await expect(page.getByRole('link', { name: 'Discard draft' })).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);
  await copy.getByRole('button', { name: 'Discard draft' }).click();
  await expect(copy).toHaveURL(overviewPath());
  await expect(copy.getByRole('region', { name: 'Important' })).toContainText(
    'This draft has already been discarded.',
  );
  expect((await page.goto(taskListPath()))?.status()).toBe(404);
  await openHistory(page, indicator.id);
  await expect(historyEntries(page).filter({ hasText: 'update started' })).toHaveCount(0);

  await page.goto(overviewPath());
  await page.getByRole('button', { name: 'Update indicator' }).click();

  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, 'Polarity')).toHaveText('Unchanged');
});

test('with a draft open, the Actions tab shows "Continue updating indicator" and the overview shows "Live indicator" and "Update incomplete"', async ({
  page,
}, testInfo) => {
  await page.goto(overviewPath());

  await expect(statusTags(page)).toHaveText([
    'Indicator status: Live indicator',
    'Publishing status: Update incomplete',
  ]);
  await expect(page.getByRole('button', { name: 'Update indicator' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Continue updating indicator' })).toHaveAttribute(
    'href',
    taskListPath(),
  );
  await expectNoAccessibilityViolations(page, testInfo);
});

test('the view link reads "View live indicator"', async ({ page }) => {
  await page.goto(overviewPath());

  await expect(page.getByRole('link', { name: 'View live indicator' })).toHaveAttribute(
    'href',
    new URL(publicIndicatorUrl(indicator.name)).pathname,
  );
});

test('the dashboard and the task list show "Live indicator" and "Update incomplete"', async ({
  page,
}) => {
  await page.goto('/dashboard');
  const row = page.getByRole('table').getByRole('row').filter({ hasText: indicator.name });
  // The column headers name the two statuses, so the tags carry no hidden prefix here.
  await expect(row.locator('.govuk-tag')).toHaveText(['Live', 'Update incomplete']);

  await page.goto(taskListPath());
  await expect(statusTags(page)).toHaveText([
    'Indicator status: Live indicator',
    'Publishing status: Update incomplete',
  ]);
});

test('the History tab shows "Indicator update started"', async ({ page }) => {
  await openHistory(page, indicator.id);

  await expect(historyEntries(page).first()).toHaveText(
    `${historyToday()} Indicator update started By ${PUBLISHER.name}`,
    { useInnerText: true },
  );
});

test('every task but the publishing date and update summary reads "Unchanged" against the live indicator, and those two have "No changes to publish"', async ({
  page,
}, testInfo) => {
  await page.goto(taskListPath());

  await expect(taskStatus(page, 'Polarity')).toHaveText('Unchanged');
  await expect(taskStatus(page, 'Data table')).toHaveText('Unchanged');
  await expect(taskStatus(page, 'Other comments')).toHaveText('Unchanged');
  for (const title of ['Publishing date', 'Update summary']) {
    await expect(taskStatus(page, title)).toHaveText('No changes to publish');
    await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(0);
  }
  await expectNoAccessibilityViolations(page, testInfo);
});

test('a changed task reads "Changed", and the publishing date and update summary become links reading "Incomplete"', async ({
  page,
}, testInfo) => {
  await savePolarity(page, 'Higher is better');

  await expect(taskStatus(page, 'Polarity')).toHaveText('Changed');
  await expect(taskStatus(page, 'Definition and rationale')).toHaveText('Unchanged');
  for (const title of ['Publishing date', 'Update summary']) {
    await expect(taskStatus(page, title)).toHaveText('Incomplete');
    await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  }
  await expectNoAccessibilityViolations(page, testInfo);
});

test('the update summary page asks "What is the summary of this update?", and reads "Complete" once saved', async ({
  page,
}, testInfo) => {
  await page.goto(taskListPath());
  await page.getByRole('link', { name: 'Update summary', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'What is the summary of this update?' }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);

  await page
    .getByLabel('Update summary for consumer-facing indicator history')
    .fill('Polarity corrected to higher is better.');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, 'Update summary')).toHaveText('Complete');
});

test('"Preview indicator" shows an update that keeps the published data, with "Status: Updated" and its summary under History dated as if published today', async ({
  page,
}, testInfo) => {
  await page.goto(taskListPath());
  await page.getByRole('button', { name: 'Preview indicator' }).click();
  await expect(page).toHaveURL(`${overviewPath()}/preview?from=task-list`);
  await expect(page.getByRole('tab', { name: 'Indicator', exact: true })).toBeVisible();
  await expect(page.locator('.govuk-tabs')).not.toHaveClass(/fphd-tabs--ssr/);

  await expect(page.getByRole('region', { name: 'Important' })).toHaveText(
    /This is a preview of the indicator/,
  );
  await expect(answerTo(page, 'Status')).toHaveText('Updated');
  await expect(answerTo(page, 'Period covered')).not.toHaveText(/^\[/);
  await expect(page.getByRole('region', { name: `${indicator.name} trend chart` })).toBeVisible();
  await expect(page.getByText(/\[(Not provided yet|Data isn't shown)/)).toHaveCount(0);

  // The page's downloads and lookups stay inside the preview, and answer from it.
  const preview = `${overviewPath()}/preview`;
  const indicatorTab = page.getByRole('tabpanel', { name: 'Indicator' });
  for (const [name, path] of [
    ["Download data for the areas you've chosen (CSV)", `${preview}/table.csv`],
    ['Download data for all areas (CSV)', `${preview}/all-data.csv`],
    ['Download metadata about this indicator (TXT)', `${preview}/metadata.txt`],
  ] as const) {
    const href = (await indicatorTab.getByText(name, { exact: true }).getAttribute('href')) ?? '';
    expect(href.startsWith(path), `${name} links to ${href}`).toBe(true);
    expect((await page.request.get(href)).status()).toBe(200);
  }
  // The preview's search gives the indicator's slug as publication would leave it, and its short
  // id, which the lookups name it by.
  const search = await page.request.get(
    `${preview}/indicators/search?q=${encodeURIComponent(indicator.name)}`,
  );
  const found = (
    (await search.json()) as { indicators: { name: string; slug: string; shortId: number }[] }
  ).indicators.find(({ name }) => name === indicator.name);
  expect(found?.slug).toBeTruthy();
  expect(found?.shortId).toBeGreaterThan(0);
  const shortId = String(found?.shortId);
  // The sample data covers England alone, which no area list offers, so both lists are empty.
  const lookup = await page.request.get(`${preview}/geographies?indicator=${shortId}`);
  expect(lookup.status()).toBe(200);
  expect(await lookup.json()).toEqual(
    await (await page.request.get(`/geographies?indicator=${shortId}`)).json(),
  );
  // The Compare areas tab's region and neighbour lookups go through the preview too.
  const compareAreas = await page.request.get(
    `${preview}/compare-areas?${new URLSearchParams({
      indicator: shortId,
      displayGroup: 'Local authorities',
      parents: '1',
      areaCode: 'E06000001',
    })}`,
  );
  expect(compareAreas.status()).toBe(200);
  expect(await compareAreas.json()).toEqual({
    parents: expect.any(Array),
    neighbours: expect.any(Array),
  });

  await page.getByRole('tab', { name: 'About this indicator', exact: true }).click();
  const about = page.getByRole('tabpanel', { name: 'About this indicator' });
  await expect(answerTo(page, 'Polarity')).toHaveText('Higher is better');
  // History is a section of the About tab, as on the public page.
  await expect(about.getByRole('heading', { level: 2, name: 'History' })).toBeVisible();
  await expect(
    about
      .locator('.govuk-summary-list__row')
      .filter({
        has: page.getByRole('term').filter({ hasText: new RegExp(`^${historyToday()}$`) }),
      })
      .locator('dd'),
  ).toHaveText('Polarity corrected to higher is better.');
  await expectNoAccessibilityViolations(page, testInfo);

  // A comparison with a published indicator stays in the preview.
  await page.goto(`${preview}?compareWith=${MORTALITY_SHORT_ID}`);
  await expect(page).toHaveURL(`${preview}?compareWith=${MORTALITY_SHORT_ID}`);
  await expect(page.getByRole('tabpanel', { name: 'Compare indicators' })).toContainText(
    MORTALITY_NAME,
  );
});

test('on an update the publishing date page asks "When should this update be published?" and whether the update needs to be fast-tracked, refuses a date under 4 weeks ahead, and reads "Complete" once saved', async ({
  page,
}, testInfo) => {
  await page.goto(taskListPath());
  await page.getByRole('link', { name: 'Publishing date', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'When should this update be published?' }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'This update needs to be fast-tracked' }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);

  // An update needs 4 weeks' notice, not a new indicator's 8.
  const date = page.getByRole('group', { name: 'Date' });
  const tooSoon = ukDateInDays(27);
  await date.getByLabel('Day', { exact: true }).fill(tooSoon.day);
  await date.getByLabel('Month', { exact: true }).fill(tooSoon.month);
  await date.getByLabel('Year', { exact: true }).fill(tooSoon.year);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert').getByRole('link')).toHaveText([
    'Publishing date and time must be at least 4 weeks in the future',
  ]);

  await date.getByLabel('Day', { exact: true }).fill('1');
  await date.getByLabel('Month', { exact: true }).fill('4');
  await date.getByLabel('Year', { exact: true }).fill(String(new Date().getFullYear() + 2));
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, 'Publishing date')).toHaveText('Complete');
});

test('the QA confirmation reads "Incomplete" on an update, though the live indicator was checked, and asks "Have you done a QA check for this update?"', async ({
  page,
}, testInfo) => {
  await page.goto(taskListPath());
  await expect(taskStatus(page, 'QA confirmation')).toHaveText('Incomplete');

  await page.getByRole('link', { name: 'QA confirmation', exact: true }).click();

  await expect(
    page.getByRole('heading', { level: 1, name: 'Have you done a QA check for this update?' }),
  ).toBeVisible();
  await expect(
    page.getByText('You must be a different team member to the one who created this update'),
  ).toBeVisible();
  await expect(page.getByLabel('Yes', { exact: true })).not.toBeChecked();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('the publisher who started the update is told "You created this update, so a different team member must do the QA check"', async ({
  page,
}) => {
  await page.goto(`/publish/indicators/${indicator.id}/qa-confirmation`);
  await page.getByLabel('Yes', { exact: true }).check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(
    page.getByRole('alert').getByRole('link', {
      name: 'You created this update, so a different team member must do the QA check',
    }),
  ).toBeVisible();
});

test('an update is not offered for review until a teammate has done the QA check, which then reads "Complete"', async ({
  browser,
  page,
}) => {
  await page.goto(taskListPath());
  await expect(taskStatus(page, 'Publishing date')).toHaveText('Complete');
  await expect(page.getByRole('button', { name: 'Submit for review' })).toHaveCount(0);

  await asUser(browser, SECOND_TEAM_A_PUBLISHER, async (teammate) => {
    await teammate.goto(`/publish/indicators/${indicator.id}/qa-confirmation`);
    await teammate.getByLabel('Yes', { exact: true }).check();
    await teammate.getByRole('button', { name: 'Continue' }).click();
    await expect(teammate).toHaveURL(taskListPath());
  });

  await page.goto(taskListPath());
  await expect(taskStatus(page, 'QA confirmation')).toHaveText('Complete');
  await expect(page.getByRole('button', { name: 'Submit for review' })).toBeVisible();
});

test('a task saved back to its live answers reads "Unchanged" again', async ({ page }) => {
  await savePolarity(page, 'Lower is better');

  await expect(taskStatus(page, 'Polarity')).toHaveText('Unchanged');
  await expect(taskStatus(page, 'Publishing date')).toHaveText('No changes to publish');
  await expect(taskStatus(page, 'Update summary')).toHaveText('No changes to publish');
});

test('on an update, the research and statistics link page lists the live links under "Previous links", each dated and with a "Remove" button, and asks the same question below, starting blank and optional', async ({
  page,
}, testInfo) => {
  await page.goto(taskListPath());
  await expect(taskStatus(page, RESEARCH_LINKS_TASK)).toHaveText('Unchanged');
  await page.getByRole('link', { name: RESEARCH_LINKS_TASK, exact: true }).click();

  await expect(page.getByRole('heading', { level: 1, name: RESEARCH_LINKS_TITLE })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Previous links' })).toBeVisible();
  const previous = page.locator('.fphd-added-list__item');
  await expect(previous).toHaveCount(1);
  // The indicator was published today with the sample link.
  await expect(previous).toContainText(historyToday());
  await expect(previous.getByRole('link', { name: SAMPLE_LINK.text })).toHaveAttribute(
    'href',
    SAMPLE_LINK.url,
  );
  await expect(previous.getByRole('button', { name: `Remove ${SAMPLE_LINK.text}` })).toBeVisible();
  await expect(page.getByRole('main').getByRole('radio', { checked: true })).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);

  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, RESEARCH_LINKS_TASK)).toHaveText('Unchanged');
});

test('a link added or removed marks the task "Changed", and a link added during the update can still be changed or dropped before the update is submitted', async ({
  page,
}) => {
  await addResearchLink(page, UPDATE_LINK);
  await expect(taskStatus(page, RESEARCH_LINKS_TASK)).toHaveText('Changed');

  // The link added in this update can be changed.
  await page.goto(researchLinksPath());
  await expect(hasResearchLink(page, 'Yes')).toBeChecked();
  await expect(page.getByLabel('Enter URL')).toHaveValue(UPDATE_LINK.url);
  await page.getByLabel('Enter link text').fill('Profile update: February 2027');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.goto(researchLinksPath());
  await expect(page.getByLabel('Enter link text')).toHaveValue('Profile update: February 2027');

  // And dropped, which leaves the links as the live indicator has them.
  await hasResearchLink(page, 'No').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, RESEARCH_LINKS_TASK)).toHaveText('Unchanged');

  // Remove takes a live link out of the page, and saves nothing until Continue.
  await page.goto(researchLinksPath());
  await page.getByRole('button', { name: `Remove ${SAMPLE_LINK.text}` }).click();
  await expect(page.getByRole('heading', { name: 'Previous links' })).toHaveCount(0);
  await page.goto(taskListPath());
  await expect(taskStatus(page, RESEARCH_LINKS_TASK)).toHaveText('Unchanged');

  await page.goto(researchLinksPath());
  await page.getByRole('button', { name: `Remove ${SAMPLE_LINK.text}` }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, RESEARCH_LINKS_TASK)).toHaveText('Changed');

  // Adding the same link back leaves the links as the live indicator has them again.
  await addResearchLink(page, SAMPLE_LINK);
  await expect(taskStatus(page, RESEARCH_LINKS_TASK)).toHaveText('Unchanged');
});

test('an update is not offered for review while no task is changed', async ({ page }) => {
  await page.goto(taskListPath());

  await expect(page.getByRole('button', { name: 'Submit for review' })).toHaveCount(0);
});

const DATA_TABLE_HEADER = 'area_code,period_start,period_end,value';
// The one row the indicator was published with.
const PUBLISHED_ROW = 'E92000001,2019-04-01,2020-03-31,83.8';
const REVISED_ROW = 'E92000001,2019-04-01,2020-03-31,83.9';
const NEW_ROW = 'E92000001,2020-04-01,2021-03-31,84.1';

const DATA_TABLE_UPDATE_HEADING = 'What data table update do you need to make?';

function dataTablePath(page = '') {
  return `/publish/indicators/${indicator.id}/data-table${page}`;
}

/** Answers the page asking what to update, from wherever it is open, and goes to the upload. */
async function chooseDataTableUpdate(page: Page, kinds: readonly string[] | 'replace') {
  if (kinds === 'replace') {
    await page.getByLabel('Replace all existing data').check();
  } else {
    await page.getByLabel('Add, revise or correct data').check();
    for (const kind of kinds) await page.getByLabel(kind).check();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Upload indicator data table' }),
  ).toBeVisible();
}

async function uploadRows(page: Page, ...rows: string[]) {
  await page.getByLabel('Upload indicator data table').setInputFiles({
    name: 'data.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([DATA_TABLE_HEADER, ...rows].join('\n')),
  });
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** The check page's counts, each as its label and number. */
function dataChanges(page: Page) {
  return page.locator('.govuk-summary-list__row');
}

test('the Data table task of an update asks what update to make, and which kinds, before the upload', async ({
  page,
}, testInfo) => {
  // The draft still has the live indicator's data, so there is no upload of its own to check.
  await page.goto(dataTablePath('/check'));
  await expect(page).toHaveURL(dataTablePath('/update'));
  await expect(
    page.getByRole('heading', { level: 1, name: DATA_TABLE_UPDATE_HEADING }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);

  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page
      .getByRole('alert')
      .getByRole('link', { name: 'Select what data table update you need to make' }),
  ).toBeVisible();

  await page.getByLabel('Add, revise or correct data').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page
      .getByRole('alert')
      .getByRole('link', { name: 'Select at least one type of data table update' }),
  ).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);

  await page.goto(dataTablePath());
  await expect(page).toHaveURL(dataTablePath('/update'));
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the kinds of update are chosen, shown on the upload page, and kept when a file is refused', async ({
    page,
  }) => {
    await page.goto(dataTablePath('/update'));
    await chooseDataTableUpdate(page, ['Add new data', 'Revise existing data']);
    const chosen = page.getByRole('main').getByRole('listitem');
    await expect(chosen).toHaveText(['add new data', 'revise existing data']);

    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(
      page.getByRole('alert').getByRole('link', { name: 'Select a data table' }),
    ).toBeVisible();
    await expect(chosen.filter({ hasNotText: 'Select a data table' })).toHaveText([
      'add new data',
      'revise existing data',
    ]);

    await page.getByRole('link', { name: 'Change the type of data table update' }).click();
    await expect(page.getByLabel('Add new data')).toBeChecked();
    await expect(page.getByLabel('Revise existing data')).toBeChecked();
    await expect(page.getByLabel('Correct existing data')).not.toBeChecked();
  });
});

test('replacing the data of an update with the same data says nothing is different, and leaves the Data table task "Unchanged"', async ({
  page,
}, testInfo) => {
  await page.goto(dataTablePath('/update'));
  await chooseDataTableUpdate(page, 'replace');
  await uploadRows(page, PUBLISHED_ROW);

  await expect(page).toHaveURL(dataTablePath('/check'));
  await expect(
    page.getByText(
      'Nothing in your data table is different from the data already in the indicator.',
    ),
  ).toBeVisible();
  await expect(dataChanges(page)).toHaveCount(0);
  await expectNoAccessibilityViolations(page, testInfo);

  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, 'Data table')).toHaveText('Unchanged');
});

test('the check page of a replacement counts the data values it replaces, adds and removes', async ({
  page,
}) => {
  await page.goto(dataTablePath('/update'));
  await chooseDataTableUpdate(page, 'replace');
  await uploadRows(page, NEW_ROW);

  await expect(page).toHaveURL(dataTablePath('/check'));
  await expect(dataChanges(page)).toHaveText([
    /^Number of data values replaced\s*0$/,
    /^Number of new data values added\s*1$/,
    /^Number of data values removed\s*1$/,
  ]);

  await page.getByRole('button', { name: 'Choose a different data table' }).click();
  await expect(page).toHaveURL(dataTablePath('/update?updateKinds=replace'));
  await expect(page.getByLabel('Replace all existing data')).toBeChecked();
});

test('a file that changes a row is refused when only adding, and loads once revising is chosen too, making the Data table task "Changed"', async ({
  page,
}, testInfo) => {
  await page.goto(dataTablePath('/update'));
  await chooseDataTableUpdate(page, ['Add new data']);
  await uploadRows(page, REVISED_ROW, NEW_ROW);

  await expect(page).toHaveURL(dataTablePath('/problems'));
  await expectNoAccessibilityViolations(page, testInfo);
  await page
    .getByRole('link', { name: 'change the type of data table update you want to make' })
    .click();

  await expect(
    page.getByRole('heading', { level: 1, name: DATA_TABLE_UPDATE_HEADING }),
  ).toBeVisible();
  await expect(page.getByLabel('Add new data')).toBeChecked();
  await chooseDataTableUpdate(page, ['Revise existing data']);
  await uploadRows(page, REVISED_ROW, NEW_ROW);

  await expect(page).toHaveURL(dataTablePath('/check'));
  await expect(dataChanges(page)).toHaveText([
    /^Number of new data values added\s*1$/,
    /^Number of revised data values\s*1$/,
  ]);
  await expect(page.getByText('Your upload contains 2 new or changed rows')).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);

  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, 'Data table')).toHaveText('Changed');
});

test('an update can be submitted once at least one task is "Changed" and the publishing date and update summary are complete, and the overview\'s banner reads "Update successfully submitted for review."', async ({
  page,
}, testInfo) => {
  await savePolarity(page, 'Higher is better');
  await page.goto(`/publish/indicators/${indicator.id}/definition-and-rationale`);
  await page.getByLabel('What is the rationale for this indicator?').fill(UPDATED_RATIONALE);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(taskListPath());
  await expect(taskStatus(page, 'Definition and rationale')).toHaveText('Changed');
  await expect(taskStatus(page, 'Publishing date')).toHaveText('Complete');
  await expect(taskStatus(page, 'Update summary')).toHaveText('Complete');

  await page.getByRole('button', { name: 'Submit for review' }).click();

  await expect(page).toHaveURL(overviewPath());
  await expect(page.getByText('Update successfully submitted for review.')).toBeVisible();
  await expectNoAccessibilityViolations(page, testInfo);
});

test('a submitted update has the publishing status "Update pending decision" on the overview and the dashboard', async ({
  page,
}) => {
  await page.goto(overviewPath());
  await expect(statusTags(page)).toHaveText([
    'Indicator status: Live indicator',
    'Publishing status: Update pending decision',
  ]);

  await page.goto('/dashboard');
  const row = page.getByRole('table').getByRole('row').filter({ hasText: indicator.name });
  await expect(row.locator('.govuk-tag')).toHaveText(['Live', 'Update pending decision']);
});

test('the History tab shows "Update submitted for review" with a table of "Section" and "Changes", one row per changed section and a row for the update summary', async ({
  page,
}, testInfo) => {
  await openHistory(page, indicator.id);

  const entry = historyEntries(page).first();
  await expect(entry.getByText('Update submitted for review', { exact: true })).toBeVisible();
  const table = entry.getByRole('table', { name: 'Update submitted for review' });
  await expect(table.getByRole('columnheader')).toHaveText(['Section', 'Changes']);
  await expect(table.getByRole('row').nth(1)).toHaveText(
    /^Data table\s*1 data value added\s*1 data value revised$/,
  );
  await expect(table.getByRole('row').nth(2)).toHaveText(/^Polarity\s*Higher is better$/);
  const rationale = table.getByRole('row').nth(3);
  await expect(rationale.getByRole('cell').first()).toHaveText('Definition and rationale');
  await expect(rationale.getByText('Rationale', { exact: true })).toBeVisible();
  await expect(rationale.locator('del')).toHaveText('Removed: sample');
  await expect(rationale.locator('ins')).toHaveText('Added: revised');
  await expect(table.getByRole('row').nth(4)).toHaveText(
    /^Update summary\s*Polarity corrected to higher is better\.$/,
  );
  await expectNoAccessibilityViolations(page, testInfo);
});

test.describe('the core team', () => {
  test.use({ storageState: ADMIN.storageState });

  test('the admin dashboard has an "Update decision needed (n)" tab listing the update as "Update pending decision"', async ({
    page,
  }, testInfo) => {
    await page.goto('/dashboard');
    await page.getByRole('tab', { name: /^Update decision needed \(\d+\)$/ }).click();

    const row = page
      .getByRole('table', { name: 'Updates waiting for a decision, oldest submission first' })
      .getByRole('row')
      .filter({ hasText: indicator.name });
    await expect(row.locator('.govuk-tag')).toHaveText(['Live', 'Update pending decision']);
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('the overview of an "Update pending decision" update gives the core team "Confirm update decision"', async ({
    page,
  }, testInfo) => {
    await page.goto(overviewPath());

    await expect(page.getByRole('button', { name: 'Confirm update decision' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View live indicator' })).toBeVisible();
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('"What should happen to this update?" offers four choices, and its error is "Select what should happen to this update"', async ({
    page,
  }, testInfo) => {
    await page.goto(overviewPath());
    await page.getByRole('button', { name: 'Confirm update decision' }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'What should happen to this update?' }),
    ).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(4);
    for (const label of [
      'Publish with visibility in history',
      'Publish without visibility in history',
      'IMRG review',
      'Request revisions',
    ]) {
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    }
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveTitle(/^Error: /);
    await expect(page.getByRole('alert')).toContainText('Select what should happen to this update');
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('"IMRG review" sets "Update pending review", and the History tab shows "Update sent for IMRG review"', async ({
    page,
  }) => {
    await decide(page, indicator.id, 'IMRG review');

    await expect(page).toHaveURL(overviewPath());
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Update pending review',
    ]);

    await openHistory(page, indicator.id);
    await expect(historyEntries(page).first()).toHaveText(
      `${historyToday()} Update sent for IMRG review By ${ADMIN.name}`,
      { useInnerText: true },
    );
  });

  test('an update withdrawn after a decision waits for a new one once it is submitted again', async ({
    browser,
    page,
  }) => {
    await asUser(browser, PUBLISHER, async (publisher) => {
      await publisher.goto(overviewPath());
      await publisher.getByRole('link', { name: 'Withdraw submission' }).click();
      await publisher.getByRole('button', { name: 'Withdraw submission' }).click();
      await expect(publisher).toHaveURL(overviewPath());
      await publisher.goto(taskListPath());
      await publisher.getByRole('button', { name: 'Submit for review' }).click();
      await expect(publisher).toHaveURL(overviewPath());
    });

    await page.goto(overviewPath());
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Update pending decision',
    ]);
  });

  test('"Request revisions" opens "What needs to be revised or clarified?" with an "Update summary" task that asks "Enter required revisions" and errors "Enter the revisions needed for update summary" when left empty', async ({
    page,
  }, testInfo) => {
    await decide(page, indicator.id, 'Request revisions');

    await expect(
      page.getByRole('heading', { level: 1, name: 'What needs to be revised or clarified?' }),
    ).toBeVisible();
    await expect(
      page.getByRole('group', { name: 'Publishing' }).getByLabel('Update summary', { exact: true }),
    ).toBeVisible();
    await page.getByLabel('Update summary', { exact: true }).check();
    await expect(page.locator('textarea[name="flags.update-summary"]')).toHaveAccessibleName(
      'Enter required revisions',
    );
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('button', { name: 'Continue' }).click();
    await expectErrorSummaryReady(page);
    await expect(page.getByRole('alert').getByRole('link')).toHaveText([
      'Enter the revisions needed for update summary',
    ]);
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('"Publish with visibility in history" goes to "Review publication date", and the overview shows "Update pending scheduling", then "Update publishing scheduled"', async ({
    page,
  }, testInfo) => {
    await decide(page, indicator.id, 'Publish with visibility in history');

    await expect(page).toHaveURL(`${overviewPath()}/publication-date`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Review publication date' }),
    ).toBeVisible();

    await page.goto(overviewPath());
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Update pending scheduling',
    ]);

    // The publisher asked for a date two years ahead, so the worker never publishes it in a run.
    await page.getByRole('button', { name: 'Review publication date' }).click();
    await page.getByRole('button', { name: 'Submit' }).click();

    await expect(page).toHaveURL(overviewPath());
    await expect(page.getByText('Indicator publication date confirmed')).toBeVisible();
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Update publishing scheduled',
    ]);
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('the History tab shows "Update approved for publishing with visibility in history" and "Publication date confirmed" by the core team member', async ({
    page,
  }) => {
    await openHistory(page, indicator.id);

    await expect(historyEntries(page).nth(0)).toHaveText(
      `${historyToday()} Publication date confirmed By ${ADMIN.name}`,
      { useInnerText: true },
    );
    await expect(historyEntries(page).nth(1)).toHaveText(
      `${historyToday()} Update approved for publishing with visibility in history By ${ADMIN.name}`,
      { useInnerText: true },
    );
  });

  test('"Request revisions" sends the update back as "Revisions or clarifications needed", with a History entry listing the flagged tasks', async ({
    browser,
    page,
  }, testInfo) => {
    await asUser(browser, PUBLISHER, (publisher) => submitUpdate(publisher, sentBack.id));

    await decide(page, sentBack.id, 'Request revisions');
    await page.getByLabel('Update summary', { exact: true }).check();
    // Every task reveals a box with the same label, so this one is found by its name.
    await page
      .locator('textarea[name="flags.update-summary"]')
      .fill('Say why the polarity changed.');
    await page.getByLabel('Data table', { exact: true }).check();
    await page.locator('textarea[name="flags.data-table"]').fill('Check the value for England.');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(overviewPath(sentBack.id));
    await expect(
      page.getByText('Revisions or clarifications requested before update can be published'),
    ).toBeVisible();
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Revisions or clarifications needed',
    ]);
    await expectNoAccessibilityViolations(page, testInfo);

    await openHistory(page, sentBack.id);
    const entry = historyEntries(page).first();
    await expect(
      entry.getByText('Revisions or clarifications requested before IMRG review', { exact: true }),
    ).toBeVisible();
    await expect(entry.getByText(`By ${ADMIN.name}`)).toBeVisible();
    await expect(entry.getByRole('row').nth(1)).toHaveText(
      /^Data table\s*Check the value for England\.$/,
    );
    await expect(entry.getByRole('row').nth(2)).toHaveText(
      /^Update summary\s*Say why the polarity changed\.$/,
    );
  });
});

test.describe('the publisher responding to the core team', () => {
  test('the overview offers "Respond to requested revisions", and the dashboard reads "Revisions or clarifications needed"', async ({
    page,
  }, testInfo) => {
    await page.goto('/dashboard');
    const row = page.getByRole('table').getByRole('row').filter({ hasText: sentBack.name });
    await expect(row.locator('.govuk-tag')).toHaveText([
      'Live',
      'Revisions or clarifications needed',
    ]);

    await page.goto(overviewPath(sentBack.id));
    await expect(page.getByRole('link', { name: 'Continue updating indicator' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Respond to requested revisions' }).click();

    await expect(page).toHaveURL(taskListPath(sentBack.id));
    await expectNoAccessibilityViolations(page, testInfo);
  });

  test('the update task list shows the flagged "Update summary" as "Revisions needed" with the request, and "Response to revisions or clarifications" in the Notes for IMRG review group', async ({
    page,
  }) => {
    await page.goto(taskListPath(sentBack.id));

    const summary = taskRow(page, 'Update summary');
    await expect(summary).toContainText(`Comment from ${ADMIN.name}:`);
    await expect(summary).toContainText('Say why the polarity changed.');
    // An update's flagged task reads "Revisions needed" in orange, whoever sent it back.
    await expect(summary.getByText('Revisions needed')).toHaveClass(/govuk-tag--orange/);
    await expect(taskStatus(page, 'Polarity')).toHaveText('Changed');
    const notes = page
      .getByRole('heading', { level: 2, name: 'Notes for IMRG review (not visible to consumers)' })
      .locator('xpath=..');
    await expect(notes.getByRole('link', { name: REPLY })).toBeVisible();
    await expect(taskRow(page, REPLY).getByText('Incomplete')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit for review' })).toHaveCount(0);
  });

  test('the flagged "Data table" opens the live data to check, and confirming it clears the flag without another upload', async ({
    page,
  }, testInfo) => {
    await page.goto(taskListPath(sentBack.id));
    await page.getByRole('link', { name: 'Data table', exact: true }).click();

    await expect(page).toHaveURL(`/publish/indicators/${sentBack.id}/data-table/check`);
    await expect(page.getByText('The live indicator contains 1 row')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose a different data table' })).toBeVisible();
    await expectNoAccessibilityViolations(page, testInfo);

    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(taskListPath(sentBack.id));
    await expect(taskStatus(page, 'Data table')).toHaveText('Unchanged');
  });

  test('a resubmitted update goes back to "Update pending decision", and the History tab shows "Update resubmitted for review." with "Revisions made"', async ({
    page,
  }) => {
    await page.goto(`/publish/indicators/${sentBack.id}/update-summary`);
    // Hydration puts a textarea's server-rendered text back over anything typed before it.
    await expectHydrated(page);
    await page
      .getByLabel('Update summary for consumer-facing indicator history')
      .fill('Polarity corrected to higher is better, as the source states.');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(taskRow(page, 'Update summary').getByText('Revisions needed')).toHaveCount(0);
    await writeReply(page, sentBack.id, 'Said why the polarity changed.');
    await expect(taskRow(page, REPLY).getByText('Complete', { exact: true })).toHaveClass(
      /govuk-tag--green/,
    );

    await page.getByRole('button', { name: 'Submit for review' }).click();

    await expect(page).toHaveURL(overviewPath(sentBack.id));
    await expect(page.getByText('Update successfully submitted for review.')).toBeVisible();
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Update pending decision',
    ]);

    await openHistory(page, sentBack.id);
    const entry = historyEntries(page).first();
    await expect(entry.getByText('Update resubmitted for review.', { exact: true })).toBeVisible();
    await expect(entry.getByText(`By ${PUBLISHER.name}`)).toBeVisible();
    await expect(entry.getByRole('row').nth(1)).toHaveText(/^Data table\s*No revisions made$/);
    await expect(entry.getByRole('row').nth(2)).toHaveText(/^Update summary\s*Revisions made$/);
    await expect(entry.getByRole('row').nth(3)).toHaveText(
      /^Response to revisions or clarifications\s*Said why the polarity changed\.$/,
    );
  });
});

test.describe('IMRG review of an update', () => {
  test('the IMRG manager assigns a reviewer with "Assign reviewer to update", the banner reads "Reviewers successfully assigned to update", and the link becomes "Change reviewer for this update"', async ({
    browser,
  }, testInfo) => {
    await asUser(browser, PUBLISHER, (publisher) => submitUpdate(publisher, reviewed.id));
    await asUser(browser, ADMIN, (admin) => decide(admin, reviewed.id, 'IMRG review'));

    await asUser(browser, IMRG_MANAGER, async (manager) => {
      await manager.goto(overviewPath(reviewed.id));
      await manager.getByRole('button', { name: 'Assign reviewer to update' }).click();
      await addReviewer(manager, IMRG_REVIEWER.name);
      await manager.getByRole('button', { name: 'Continue' }).click();

      await expect(manager).toHaveURL(overviewPath(reviewed.id));
      await expect(manager.getByText('Reviewers successfully assigned to update')).toBeVisible();
      await expect(
        manager.getByRole('link', { name: 'Change reviewer for this update' }),
      ).toBeVisible();
      await expectNoAccessibilityViolations(manager, testInfo);
    });
  });

  test('the History tab shows "Update assigned for review by …"', async ({ page }) => {
    await openHistory(page, reviewed.id);

    await expect(historyEntries(page).first()).toHaveText(
      `${historyToday()} Update assigned for review by ${IMRG_REVIEWER.name}. By ${IMRG_MANAGER.name}`,
      { useInnerText: true },
    );
  });

  test('"Submit review response" on an update goes to "Can this update be published?", which errors "Select whether you approve this update for publishing"', async ({
    browser,
  }, testInfo) => {
    await asUser(browser, IMRG_REVIEWER, async (reviewer) => {
      await reviewer.goto(overviewPath(reviewed.id));
      await reviewer.getByRole('button', { name: 'Submit review response' }).click();

      await expect(
        reviewer.getByRole('heading', { level: 1, name: 'Can this update be published?' }),
      ).toBeVisible();
      await expect(reviewer.getByText(`Indicator name: ${reviewed.name}`)).toBeVisible();
      await expect(reviewer.getByText(/^Scheduled publication date: 1 April \d{4}/)).toBeVisible();
      await expectNoAccessibilityViolations(reviewer, testInfo);

      await reviewer.getByRole('button', { name: 'Continue' }).click();
      await expectErrorSummaryReady(reviewer);
      await expect(reviewer).toHaveTitle(/^Error: /);
      await expect(reviewer.getByRole('alert')).toContainText(
        'Select whether you approve this update for publishing',
      );
      await expectNoAccessibilityViolations(reviewer, testInfo);
    });
  });

  test('"No" asks nothing more and goes to "What needs to be revised or clarified?" with the Update summary task, which asks "Enter required revisions" and errors "Enter the revisions needed for update summary" when left empty, and sends the update back as "Revisions or clarifications needed" with its banner', async ({
    browser,
  }, testInfo) => {
    await asUser(browser, IMRG_REVIEWER, async (reviewer) => {
      await reviewer.goto(`${overviewPath(reviewed.id)}/review/update-approval`);
      await reviewer.getByLabel('No', { exact: true }).check();
      await expect(reviewer.getByRole('checkbox')).toHaveCount(0);
      await reviewer.getByRole('button', { name: 'Continue' }).click();

      await expect(
        reviewer.getByRole('heading', { level: 1, name: 'What needs to be revised or clarified?' }),
      ).toBeVisible();
      await expect(
        reviewer
          .getByRole('group', { name: 'Publishing' })
          .getByLabel('Update summary', { exact: true }),
      ).toBeVisible();
      await reviewer.getByLabel('Update summary', { exact: true }).check();
      await expect(reviewer.locator('textarea[name="flags.update-summary"]')).toHaveAccessibleName(
        'Enter required revisions',
      );
      await reviewer.getByRole('button', { name: 'Continue' }).click();
      await expectErrorSummaryReady(reviewer);
      await expect(reviewer.getByRole('alert').getByRole('link')).toHaveText([
        'Enter the revisions needed for update summary',
      ]);
      await expectNoAccessibilityViolations(reviewer, testInfo);
      await reviewer.getByLabel('Update summary', { exact: true }).uncheck();
      await expect(
        reviewer.getByLabel('High-level comments or clarification requests'),
      ).not.toBeChecked();
      await reviewer.getByLabel('High-level comments or clarification requests').check();
      await reviewer
        .getByLabel('Enter comments or requests')
        .fill('Which source says higher is better?');
      await reviewer.getByRole('button', { name: 'Continue' }).click();

      await expect(reviewer).toHaveURL(overviewPath(reviewed.id));
      await expect(
        reviewer.getByText('Revisions or clarifications requested before update can be published'),
      ).toBeVisible();
      await expect(statusTags(reviewer)).toHaveText([
        'Indicator status: Live indicator',
        'Publishing status: Revisions or clarifications needed',
      ]);
      await expectNoAccessibilityViolations(reviewer, testInfo);
    });
  });

  test('the publisher responds with "Respond to clarification request", and the resubmitted update goes back to "Update pending decision"', async ({
    page,
  }, testInfo) => {
    await page.goto(overviewPath(reviewed.id));
    await page.getByRole('button', { name: 'Respond to clarification request' }).click();

    await expect(page).toHaveURL(taskListPath(reviewed.id));
    const reply = taskRow(page, REPLY);
    await expect(reply).toContainText(`Comment from ${IMRG_REVIEWER.name}:`);
    await expect(reply).toContainText('Which source says higher is better?');
    await expect(taskStatus(page, 'Polarity')).toHaveText('Changed');
    await expectNoAccessibilityViolations(page, testInfo);

    await writeReply(page, reviewed.id, 'The source is the annual report.');
    await page.getByRole('button', { name: 'Submit for review' }).click();

    await expect(page).toHaveURL(overviewPath(reviewed.id));
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Update pending decision',
    ]);

    await openHistory(page, reviewed.id);
    await expect(historyEntries(page).nth(0)).toContainText('Update resubmitted for review.');
    await expect(historyEntries(page).nth(1)).toContainText(
      'Revisions or clarifications requested before update can be approved for publishing.',
    );
    await expect(historyEntries(page).nth(1)).toContainText(`By ${IMRG_REVIEWER.name}`);
  });

  test('sent to IMRG again and assigned, "Yes" approves the update: the banner reads "Update approved for publishing" and the update "Update pending scheduling"', async ({
    browser,
  }, testInfo) => {
    await asUser(browser, ADMIN, (admin) => decide(admin, reviewed.id, 'IMRG review'));
    await assignReviewers(browser, reviewed.id, [IMRG_REVIEWER.name]);

    await asUser(browser, IMRG_REVIEWER, async (reviewer) => {
      await reviewer.goto(overviewPath(reviewed.id));
      await reviewer.getByRole('button', { name: 'Submit review response' }).click();
      await reviewer.getByLabel('Yes', { exact: true }).check();
      await reviewer.getByRole('button', { name: 'Continue' }).click();

      await expect(reviewer).toHaveURL(overviewPath(reviewed.id));
      await expect(reviewer.getByRole('alert')).toContainText('Update approved for publishing');
      await expect(statusTags(reviewer)).toHaveText([
        'Indicator status: Live indicator',
        'Publishing status: Update pending scheduling',
      ]);
      await expectNoAccessibilityViolations(reviewer, testInfo);

      await openHistory(reviewer, reviewed.id);
      await expect(historyEntries(reviewer).first()).toHaveText(
        `${historyToday()} Update approved for publishing By ${IMRG_REVIEWER.name}`,
        { useInnerText: true },
      );
    });
  });
});

test.describe('publishing an update', () => {
  test.use({ storageState: ADMIN.storageState });

  test('at its publication time a renamed update moves the public page to its new name, lists its summary under History, and the History tab reads "Indicator published"', async ({
    browser,
    page,
  }, testInfo) => {
    // Four minutes covers the update, a wait of up to 75 seconds for the publication time, and up
    // to 65 seconds more for the worker's sweep to publish it.
    test.setTimeout(4 * MINUTE);
    const name = `${renamed.name} renamed`;
    await asUser(browser, PUBLISHER, (publisher) =>
      submitUpdate(publisher, renamed.id, { rename: name, link: UPDATE_LINK }),
    );
    await decide(page, renamed.id, 'Publish with visibility in history');
    const publishAt = nextPublicationTime(Date.now());
    await confirmPublicationAt(page, renamed.id, publishAt);
    // Without the invitee's access, public-web would send every request for the indicator to the
    // private beta page, which answers 200 whether or not the indicator is published.
    await addInviteeAccess(page.context());
    expect((await page.request.get(publicIndicatorUrl(name))).status()).toBe(404);

    await waitForPublication(page, name, publishAt);

    expect(Date.now()).toBeGreaterThanOrEqual(publishAt);
    const moved = await page.request.get(publicIndicatorUrl(renamed.name), { maxRedirects: 0 });
    expect(moved.status()).toBe(302);
    expect(moved.headers().location).toBe(new URL(publicIndicatorUrl(name)).pathname);
    await openIndicatorPage(page, publicIndicatorUrl(name));
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await page.getByRole('tab', { name: 'About this indicator', exact: true }).click();
    const about = page.locator('#indicator-about');
    // The link the update added is the latest release, after the rationale.
    await expect(answerTo(page, 'Latest GOV.UK research and statistics release')).toHaveText(
      UPDATE_LINK.text,
    );
    await expect(about.getByRole('link', { name: UPDATE_LINK.text, exact: true })).toHaveAttribute(
      'href',
      UPDATE_LINK.url,
    );
    await expect(about.getByRole('heading', { level: 2, name: 'History' })).toBeVisible();
    await expect(about.locator('h3:has-text("Updates") + dl')).toHaveText(
      `${historyToday()}Polarity corrected to higher is better.`,
    );
    // The link the indicator was first published with is an earlier release, dated by its
    // publication.
    await expect(
      about.locator('h3:has-text("Previous GOV.UK research and statistics releases") + dl'),
    ).toHaveText(`${historyToday()}${SAMPLE_LINK.text}`);
    await expectNoAccessibilityViolations(page, testInfo);

    await page.goto(overviewPath(renamed.id));
    await expect(statusTags(page)).toHaveText([
      'Indicator status: Live indicator',
      'Publishing status: Published',
    ]);
    await openHistory(page, renamed.id);
    await expect(historyEntries(page).first()).toHaveText(`${historyToday()} Indicator published`, {
      useInnerText: true,
    });
  });
});
