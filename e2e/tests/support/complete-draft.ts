import { type Browser, expect, type Page } from '@playwright/test';

import { createDraft } from './create-indicator.ts';
import {
  PUBLISHER,
  PUBLISHER_AND_REVIEWER,
  SECOND_TEAM_A_PUBLISHER,
  type SignedInUser,
  TEAM_B_PUBLISHER,
  TEAM_C_PUBLISHER,
  TEAMS_A_AND_B_PUBLISHER,
} from './sign-in.ts';

/** Fetches a section page and returns the version in its form, which a save must send back. */
export async function shownVersion(page: Page, path: string): Promise<string> {
  const html = await (await page.request.get(path)).text();
  const version = /<input[^>]*name="version"[^>]*value="([0-9a-f]{64})"/.exec(html)?.[1];
  expect(version, `${path} carries no version`).toBeDefined();
  return version ?? '';
}

/**
 * A teammate of each publisher who creates drafts in the specs, who may do the QA check of their
 * drafts, which the API refuses from the draft's creator.
 */
const QA_CHECKERS = new Map<SignedInUser, SignedInUser>([
  [PUBLISHER, SECOND_TEAM_A_PUBLISHER],
  [SECOND_TEAM_A_PUBLISHER, PUBLISHER],
  [TEAM_B_PUBLISHER, TEAMS_A_AND_B_PUBLISHER],
  [TEAM_C_PUBLISHER, PUBLISHER_AND_REVIEWER],
  [PUBLISHER_AND_REVIEWER, TEAM_C_PUBLISHER],
]);

/** The teammate who does the QA check of the drafts `publisher` creates. */
function qaCheckerFor(publisher: SignedInUser): SignedInUser {
  const checker = QA_CHECKERS.get(publisher);
  if (checker === undefined) throw new Error(`No QA checker is set for ${publisher.name}`);
  return checker;
}

/**
 * Ticks the draft's QA check as `checker`, in a browser context of their own beside `page`'s,
 * posting the page's form as its Continue button does.
 */
export async function confirmQaCheck(page: Page, id: string, checker: SignedInUser): Promise<void> {
  const browser = page.context().browser();
  if (browser === null) throw new Error('confirmQaCheck needs a page in a browser it can share');
  const context = await browser.newContext({ storageState: checker.storageState });
  try {
    const checkerPage = await context.newPage();
    const path = `/publish/indicators/${id}/qa-confirmation`;
    const version = await shownVersion(checkerPage, path);
    const response = await checkerPage.request.post(path, {
      form: { version, qaConfirmed: 'yes' },
      maxRedirects: 0,
    });
    expect(response.headers().location, 'the QA check was refused').toBe(
      `/publish/indicators/${id}/task-list`,
    );
  } finally {
    await context.close();
  }
}

/**
 * Answers every task on a new draft, data table included, so that it may be submitted. Posts the
 * task list's sample answers form as its button does, then has `qaChecker`, a teammate of the
 * draft's creator, tick the QA check. The section specs cover each page's form.
 */
export async function completeDraft(
  page: Page,
  id: string,
  qaChecker: SignedInUser = SECOND_TEAM_A_PUBLISHER,
): Promise<void> {
  const base = `/publish/indicators/${id}`;
  const response = await page.request.post(`${base}/sample-answers`, { maxRedirects: 0 });
  expect(response.headers().location, 'the sample answers were refused').toBe(`${base}/task-list`);

  await confirmQaCheck(page, id, qaChecker);
}

/** Submits a complete draft for approval from its task list, as the publisher's button does. */
export async function submitDraft(page: Page, id: string): Promise<void> {
  await page.goto(`/publish/indicators/${id}/task-list`);
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page).toHaveURL(`/dashboard/indicators/${id}`);
}

/**
 * Creates, completes and submits a new indicator as `publisher`, in a browser context of their
 * own, for tests whose user comes to it after submission. Answers its id.
 */
export async function submitNewIndicator(
  browser: Browser,
  name: string,
  publisher: SignedInUser = PUBLISHER,
): Promise<string> {
  const context = await browser.newContext({ storageState: publisher.storageState });
  try {
    const page = await context.newPage();
    const id = await createDraft(page, name);
    await completeDraft(page, id, qaCheckerFor(publisher));
    await submitDraft(page, id);
    return id;
  } finally {
    await context.close();
  }
}
