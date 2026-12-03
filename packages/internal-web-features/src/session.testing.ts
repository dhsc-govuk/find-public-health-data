import { TEAMS } from '@fphd/auth';
import { createSessionContext } from '@fphd/web-server/session';
import type { RouterContextProvider } from 'react-router';

/**
 * The signed-in user's id. A user id is a UUID, so an API answer naming this user, such as a
 * draft's reviewer, passes the contract.
 */
export const SIGNED_IN_USER_ID = '00000000-0000-7000-8000-0000000000aa';

/** A loader's context as the Express host leaves it for a user holding these. */
export async function signedInContext(
  roles: readonly string[],
  teams: readonly string[] = [],
  // The fixed test teams' names, which the API would answer for them.
  teamNames: Readonly<Record<string, string>> = Object.fromEntries(
    TEAMS.map(({ id, name }) => [id, name]),
  ),
): Promise<RouterContextProvider> {
  return createSessionContext({
    sub: SIGNED_IN_USER_ID,
    roles,
    teams,
    teamNames,
    name: 'Test User',
    webRoles: ['Access'],
  });
}
