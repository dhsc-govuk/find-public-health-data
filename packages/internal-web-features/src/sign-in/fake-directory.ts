import {
  FAKE_ROLE_GROUP_IDS,
  fakeUsers,
  ROLE_GROUPS,
  TEAM_GROUP_IDS,
  TEAM_IDS,
  TEAMS,
  TEST_PUBLISHERS_GROUP_ID,
} from '@fphd/auth';
import { createFakeDirectory, type Directory } from '@fphd/web-server/directory';

/** Each fixed team's group id, by the team's own id. */
const GROUP_ID_OF_TEAM: Readonly<Record<string, string>> = {
  [TEAM_IDS.teamA]: TEAM_GROUP_IDS.teamA,
  [TEAM_IDS.teamB]: TEAM_GROUP_IDS.teamB,
  [TEAM_IDS.teamC]: TEAM_GROUP_IDS.teamC,
};

/**
 * The fake users and their groups, as the directory would describe them, for local development
 * and tests against the mock OIDC server. Teams A, B and C sit in Test publishers.
 */
export function createFakeUsersDirectory(): Directory {
  const teams = Object.fromEntries(
    fakeUsers.map((user) => [
      user.oid,
      user.teamIds.flatMap((teamId) => {
        const groupId = GROUP_ID_OF_TEAM[teamId];
        const name = TEAMS.find(({ id }) => id === teamId)?.name;
        return groupId === undefined || name === undefined
          ? []
          : [{ groupId, name, parentGroupId: TEST_PUBLISHERS_GROUP_ID }];
      }),
    ]),
  );
  const members = Object.fromEntries(
    ROLE_GROUPS.map((group) => [
      FAKE_ROLE_GROUP_IDS[group],
      fakeUsers.filter((user) => user.groups.includes(group)).map(({ oid }) => oid),
    ]),
  );

  return createFakeDirectory({ teams, members });
}
