/** The ids of the teams' `team` rows, which the migration in @fphd/db-operations inserts. */
export const TEAM_IDS = Object.freeze({
  teamA: '01a13c69-96aa-70af-81f9-10856a4023b2',
  teamB: '01a13c69-96ab-7598-9ce0-eae589a6c7e7',
  teamC: '01a13c69-96ab-7598-9ce0-ef35bcca9627',
  fingertips: '01a13ca4-5b80-76ba-bda8-93cbb4a49f64',
});

/**
 * The Entra group ids of Teams A, B and C, the test teams that `identity/` creates in Test
 * publishers. Local development, with the mock OIDC server, and dev, with Entra, use the same
 * groups, so that they agree.
 */
export const TEAM_GROUP_IDS = Object.freeze({
  teamA: '7823dfdc-e30b-43fe-b9c9-9471d52525c3',
  teamB: 'ffc4d385-2be5-4ea9-8eb6-a4c01dea7463',
  teamC: 'e8efe9cb-3395-4b4e-af70-83003ba08984',
});

/** The Test publishers role group, which holds the test teams. */
export const TEST_PUBLISHERS_GROUP_ID = '044a6430-5ef2-41d7-848c-fb86fa47bcd3';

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
