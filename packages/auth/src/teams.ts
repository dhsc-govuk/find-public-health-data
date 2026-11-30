/** The ids of the teams' `team` rows, which the migration in @fphd/db-operations inserts. */
export const TEAM_IDS = Object.freeze({
  teamA: '01a13c69-96aa-70af-81f9-10856a4023b2',
  teamB: '01a13c69-96ab-7598-9ce0-eae589a6c7e7',
  teamC: '01a13c69-96ab-7598-9ce0-ef35bcca9627',
  fingertips: '01a13ca4-5b80-76ba-bda8-93cbb4a49f64',
});

/**
 * The Entra group ids of Teams A, B and C, which local development and tests use. They're made
 * up for now: once `identity/` creates the test teams in Test publishers, these become those
 * groups' object ids, so that local development, with the mock OIDC server, and dev, with Entra,
 * agree.
 */
export const TEAM_GROUP_IDS = Object.freeze({
  teamA: '01a22cc1-3bb0-7707-b946-560741f5eaa3',
  teamB: '01a22cc1-3bb1-76c9-822d-3c0c67442930',
  teamC: '01a22cc1-3bb1-76c9-822d-4324868f76e9',
});

/** The Test publishers role group, which holds the test teams, made up for now as above. */
export const TEST_PUBLISHERS_GROUP_ID = '01a22cc1-3bb1-76c9-822d-46c7cdfe0c59';

export interface Team {
  readonly id: string;
  readonly name: string;
}

/** The teams publishers belong to, and Fingertips, which holds imported indicators and no one. */
export const TEAMS: readonly Team[] = Object.freeze([
  Object.freeze({ id: TEAM_IDS.teamA, name: 'Team A' }),
  Object.freeze({ id: TEAM_IDS.teamB, name: 'Team B' }),
  Object.freeze({ id: TEAM_IDS.teamC, name: 'Team C' }),
  Object.freeze({ id: TEAM_IDS.fingertips, name: 'Fingertips' }),
]);
