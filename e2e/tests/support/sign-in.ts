import { join } from 'node:path';

import type { Page } from '@playwright/test';

const SESSIONS_DIR = join(import.meta.dirname, '..', '..', '.auth');

/**
 * An internal user and the browser state of their session, which sign-in.setup.ts saves once a
 * run for specs to start from with `test.use({ storageState })`. Every spec shares the session, so
 * a test that signs out signs in for itself first.
 */
export type SignedInUser = { name: string; storageState: string };

export const PUBLISHER: SignedInUser = {
  name: 'Sam Taylor',
  storageState: join(SESSIONS_DIR, 'publisher.json'),
};

/** A second publisher in Team A, a teammate of `PUBLISHER`. */
export const SECOND_TEAM_A_PUBLISHER: SignedInUser = {
  name: 'Charlie Owen',
  storageState: join(SESSIONS_DIR, 'second-team-a-publisher.json'),
};

/** A publisher in Team B, which holds none of the seeded indicators. */
export const TEAM_B_PUBLISHER: SignedInUser = {
  name: 'Jordan Lee',
  storageState: join(SESSIONS_DIR, 'team-b-publisher.json'),
};

/** A publisher in Teams A and B, who chooses a new indicator's team. */
export const TEAMS_A_AND_B_PUBLISHER: SignedInUser = {
  name: 'Casey Patel',
  storageState: join(SESSIONS_DIR, 'teams-a-and-b-publisher.json'),
};

export const IMRG_MANAGER: SignedInUser = {
  name: 'Avery Clarke',
  storageState: join(SESSIONS_DIR, 'imrg-manager.json'),
};

/** An IMRG reviewer who does not publish. */
export const IMRG_REVIEWER: SignedInUser = {
  name: 'Jamie Evans',
  storageState: join(SESSIONS_DIR, 'imrg-reviewer.json'),
};

/** A second IMRG reviewer who does not publish, for a review shared with `IMRG_REVIEWER`. */
export const SECOND_IMRG_REVIEWER: SignedInUser = {
  name: 'Robin Shaw',
  storageState: join(SESSIONS_DIR, 'second-imrg-reviewer.json'),
};

/** An IMRG reviewer who also publishes, in Team C. */
export const PUBLISHER_AND_REVIEWER: SignedInUser = {
  name: 'Morgan Hughes',
  storageState: join(SESSIONS_DIR, 'publisher-and-reviewer.json'),
};

/** A second publisher in Team C, whose indicators `PUBLISHER_AND_REVIEWER` may review. */
export const TEAM_C_PUBLISHER: SignedInUser = {
  name: 'Drew Kaur',
  storageState: join(SESSIONS_DIR, 'team-c-publisher.json'),
};

export const ADMIN: SignedInUser = {
  name: 'Riley Singh',
  storageState: join(SESSIONS_DIR, 'admin.json'),
};

/**
 * Chooses a fake user on the mock OIDC server's sign-in page, once it's on screen, and waits to be
 * back in the app.
 */
export async function submitSignIn(page: Page, name: string) {
  // The page may still be on its way to the mock through a chain of redirects, so wait for the
  // mock's page before taking its origin from the address.
  await page.getByRole('heading', { level: 1, name: 'Mock sign-in' }).waitFor();
  const mock = new URL(page.url()).origin;
  await page.getByRole('button', { name, exact: true }).click();
  await page.waitForURL((url) => url.origin !== mock && url.pathname !== '/auth/callback');
}

/** Signs in from the sign-in page; where the app sends the user next is the app's business. */
export async function signInAs(page: Page, name: string) {
  await page.goto('/sign-in');
  await submitSignIn(page, name);
}
