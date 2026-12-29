import { type Database, schema } from '@fphd/db';
import { apiLogin, createTestDb, type TestDb } from '@fphd/db/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { findTeamNames, findUserContext, findUserIds, recordSignIn } from './user-repository.ts';

const { appUser, team } = schema;

const ISSUER = 'https://login.example.test/tenant/v2.0';
const OID = '01a22cb0-0000-7000-8000-00000000b001';
const PUBLISHERS = '01a22cb0-0000-7000-8000-000000000001';
const TEST_PUBLISHERS = '01a22cb0-0000-7000-8000-000000000002';
const TEAM_GROUP = '01a22cb0-0000-7000-8000-0000000000a1';
const TEST_TEAM_GROUP = '01a22cb0-0000-7000-8000-0000000000a2';

let testDb: TestDb;
let db: Database;

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
});

afterAll(async () => {
  await testDb.drop();
});

const reported = {
  groupId: TEAM_GROUP,
  name: 'Mental health',
  parentGroupId: PUBLISHERS,
  type: 'publishing' as const,
};

describe('recordSignIn', () => {
  it("creates the person's row on their first sign-in, and their team's", async () => {
    const userId = await recordSignIn(db, {
      issuer: ISSUER,
      oid: OID,
      name: 'Sam Taylor',
      teams: [reported],
    });

    const [user] = await db.select().from(appUser).where(eq(appUser.oidcSubject, OID));
    const [row] = await db.select().from(team).where(eq(team.entraGroupId, TEAM_GROUP));

    expect(user).toMatchObject({
      id: userId,
      displayName: 'Sam Taylor',
      kind: 'person',
      oidcIssuer: ISSUER,
    });
    expect(user?.lastSignedInAt).toBeInstanceOf(Date);
    expect(row).toMatchObject({
      name: 'Mental health',
      type: 'publishing',
      parentGroupId: PUBLISHERS,
    });
  });

  it('updates the name on a later sign-in, keeping the ids, and renames the team in place', async () => {
    const [before] = await db.select().from(team).where(eq(team.entraGroupId, TEAM_GROUP));

    const userId = await recordSignIn(db, {
      issuer: ISSUER,
      oid: OID,
      name: 'Sam Taylor-Jones',
      teams: [{ ...reported, name: 'Mental health and wellbeing' }],
    });

    const users = await db.select().from(appUser).where(eq(appUser.oidcSubject, OID));
    const [after] = await db.select().from(team).where(eq(team.entraGroupId, TEAM_GROUP));

    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ id: userId, displayName: 'Sam Taylor-Jones' });
    expect(after).toMatchObject({ id: before?.id, name: 'Mental health and wellbeing' });
  });
});

describe('recordSignIn as internal_api', () => {
  // internal-api may write only the columns recording a sign-in takes, and this shows they're
  // enough, for a first sign-in and a later one.
  it('records a first sign-in and a later one', async () => {
    const apiDb = testDb.connectDb({ login: apiLogin('internal_api') });
    const signIn = {
      issuer: ISSUER,
      oid: '01a22cb0-0000-7000-8000-00000000b0aa',
      name: 'Avery Clarke',
      teams: [{ ...reported, groupId: '01a22cb0-0000-7000-8000-0000000000aa' }],
    };

    const first = await recordSignIn(apiDb, signIn);
    const later = await recordSignIn(apiDb, { ...signIn, name: 'Avery Clarke-Smith' });

    expect(later).toBe(first);
  });
});

describe('findTeamNames', () => {
  it('names the teams with the ids given, and only those', async () => {
    await recordSignIn(db, {
      issuer: ISSUER,
      oid: '01a22cb0-0000-7000-8000-00000000b0cc',
      name: 'Drew Kaur',
      teams: [
        { ...reported, groupId: '01a22cb0-0000-7000-8000-0000000000c1', name: 'Smoking' },
        { ...reported, groupId: '01a22cb0-0000-7000-8000-0000000000c2', name: 'Alcohol' },
      ],
    });
    const rows = await db.select({ id: team.id, name: team.name }).from(team);
    const smoking = rows.find(({ name }) => name === 'Smoking');
    if (smoking === undefined) throw new Error('Smoking was not recorded');

    expect(await findTeamNames(db, [smoking.id])).toEqual({ [smoking.id]: 'Smoking' });
    expect(await findTeamNames(db, [])).toEqual({});
  });
});

describe('findUserContext', () => {
  beforeAll(async () => {
    await recordSignIn(db, {
      issuer: ISSUER,
      oid: OID,
      name: 'Sam Taylor-Jones',
      teams: [
        { ...reported, name: 'Mental health and wellbeing' },
        {
          groupId: TEST_TEAM_GROUP,
          name: 'Test team A',
          parentGroupId: TEST_PUBLISHERS,
          type: 'publishing',
        },
      ],
    });
  });

  it("gives the person's id and the teams among their groups whose parent holds teams here", async () => {
    const [mentalHealth] = await db.select().from(team).where(eq(team.entraGroupId, TEAM_GROUP));

    const context = await findUserContext(
      db,
      ISSUER,
      OID,
      [PUBLISHERS, TEAM_GROUP, TEST_TEAM_GROUP],
      [PUBLISHERS],
    );

    expect(context?.teamIds).toEqual([mentalHealth?.id]);
  });

  it('counts a test team only where its parent holds teams', async () => {
    const context = await findUserContext(db, ISSUER, OID, [TEST_TEAM_GROUP], [TEST_PUBLISHERS]);

    expect(context?.teamIds).toHaveLength(1);
  });

  it('gives no teams to someone whose token lists no groups', async () => {
    const context = await findUserContext(db, ISSUER, OID, [], [PUBLISHERS]);

    expect(context?.teamIds).toEqual([]);
  });

  it('answers nothing for someone FPHD has no row for', async () => {
    expect(
      await findUserContext(db, ISSUER, '01a22cb0-0000-7000-8000-00000000b0ee', [], [PUBLISHERS]),
    ).toBeUndefined();
  });
});

describe('findUserIds', () => {
  it('finds those who have signed in with this issuer, leaving out everyone else', async () => {
    const oid = '01a22cb0-0000-7000-8000-00000000b0f1';
    const neverSignedIn = '01a22cb0-0000-7000-8000-00000000b0f2';
    const userId = await recordSignIn(db, { issuer: ISSUER, oid, name: 'Alex Reed', teams: [] });

    expect(await findUserIds(db, ISSUER, [oid, neverSignedIn])).toEqual([userId]);
    expect(await findUserIds(db, 'https://other.example.test/v2.0', [oid])).toEqual([]);
    expect(await findUserIds(db, ISSUER, [])).toEqual([]);
  });
});
