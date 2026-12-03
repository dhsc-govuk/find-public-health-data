import { type ApiRole, apiRolesOf, type RoleGroup, type WebRole, webRolesOf } from './roles.ts';
import { TEAM_IDS } from './teams.ts';

export interface FakeUser {
  readonly id: string;
  /** Their Entra object ID, which the mock OIDC server puts in their tokens' `oid` claim. */
  readonly oid: string;
  readonly name: string;
  /** The role groups they're a direct member of. */
  readonly groups: readonly RoleGroup[];
  /** The API roles those groups give them. */
  readonly roles: readonly ApiRole[];
  /** The web app roles those groups give them. */
  readonly webRoles: readonly WebRole[];
  readonly teamIds: readonly string[];
}

/**
 * The fake users' `app_user` row ids, which a migration in @fphd/db-operations inserts. That
 * migration also inserted Alex Morgan, once a public-only user, and migration 0064 removes them.
 */
export const FAKE_USER_IDS = Object.freeze({
  publisherTeamA: '01a13c69-96ab-7598-9ce0-f84dbec3d5dd',
  secondPublisherTeamA: '01a1a248-ca45-70b6-912d-21b990329653',
  publisherTeamB: '01a13c69-96ab-7598-9ce0-fc3b3433f586',
  publisherTeamsAAndB: '01a13c69-96ab-7598-9ce1-00c3f4e7a399',
  publisherAndReviewer: '01a13c69-96ab-7598-9ce1-0437fbc8b7ec',
  publisherTeamC: '01a19d3e-4a0b-7591-9eb4-83550cc19ef5',
  imrgManager: '01a13c69-96ab-7598-9ce1-0a29866e38c2',
  imrgReviewer: '01a13c69-96ac-700c-9c28-84ab06327fd0',
  secondImrgReviewer: '01a19d3e-4a04-75e3-b779-49514c791db5',
  admin: '01a13c69-96ac-700c-9c28-8a01ee1fdfa8',
});

/** The fake users' Entra object IDs, made up, which only the mock OIDC server issues. */
export const FAKE_USER_OIDS = Object.freeze({
  publisherTeamA: '01a22c9c-c325-705b-80e5-2123f786337e',
  secondPublisherTeamA: '01a22c9c-c327-7092-9d61-fe4c20c04d89',
  publisherTeamB: '01a22c9c-c327-7092-9d62-001e9651e12a',
  publisherTeamsAAndB: '01a22c9c-c327-7092-9d62-06902af9f14e',
  publisherAndReviewer: '01a22c9c-c327-7092-9d62-087d82af5cd2',
  publisherTeamC: '01a22c9c-c327-7092-9d62-0c8ce0d29c0a',
  imrgManager: '01a22c9c-c327-7092-9d62-133f258607b0',
  imrgReviewer: '01a22c9c-c327-7092-9d62-15946887f35e',
  secondImrgReviewer: '01a22c9c-c327-7092-9d62-181429333c70',
  admin: '01a22c9c-c327-7092-9d62-1d566763a7ec',
});

function fakeUser(
  key: keyof typeof FAKE_USER_IDS,
  name: string,
  groups: readonly RoleGroup[],
  teamIds: readonly string[] = [],
): FakeUser {
  return Object.freeze({
    id: FAKE_USER_IDS[key],
    oid: FAKE_USER_OIDS[key],
    name,
    groups: Object.freeze([...groups]),
    roles: Object.freeze(apiRolesOf(groups)),
    webRoles: Object.freeze(webRolesOf(groups)),
    teamIds: Object.freeze([...teamIds]),
  });
}

export const fakeUsers: readonly FakeUser[] = Object.freeze([
  fakeUser('publisherTeamA', 'Sam Taylor', ['data-publisher'], [TEAM_IDS.teamA]),
  fakeUser('secondPublisherTeamA', 'Charlie Owen', ['data-publisher'], [TEAM_IDS.teamA]),
  fakeUser('publisherTeamB', 'Jordan Lee', ['data-publisher'], [TEAM_IDS.teamB]),
  fakeUser(
    'publisherTeamsAAndB',
    'Casey Patel',
    ['data-publisher'],
    [TEAM_IDS.teamA, TEAM_IDS.teamB],
  ),
  fakeUser(
    'publisherAndReviewer',
    'Morgan Hughes',
    ['data-publisher', 'imrg-reviewer'],
    [TEAM_IDS.teamC],
  ),
  fakeUser('publisherTeamC', 'Drew Kaur', ['data-publisher'], [TEAM_IDS.teamC]),
  fakeUser('imrgManager', 'Avery Clarke', ['imrg-manager']),
  fakeUser('imrgReviewer', 'Jamie Evans', ['imrg-reviewer']),
  fakeUser('secondImrgReviewer', 'Robin Shaw', ['imrg-reviewer']),
  fakeUser('admin', 'Riley Singh', ['core-admin']),
]);

export function findFakeUser(id: string): FakeUser | undefined {
  return fakeUsers.find((user) => user.id === id);
}
