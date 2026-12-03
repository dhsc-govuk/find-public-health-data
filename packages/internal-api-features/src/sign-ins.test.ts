import { request } from '@fphd/express/testing';
import { describe, expect, it, vi } from 'vitest';

import type { InternalUserRepository } from './repositories.ts';
import { SIGN_INS_PATH, signInsRouter } from './sign-ins.ts';
import {
  createRouterTestApp,
  TEST_USER_ID,
  testAuthenticator,
  testAuthorization,
} from './testing.ts';

const ISSUER = 'https://login.example.test/tenant/v2.0';
const PUBLISHERS = '01a22cb0-0000-7000-8000-000000000001';
const TEST_PUBLISHERS = '01a22cb0-0000-7000-8000-000000000002';
const TEAM_GROUP = '01a22cb0-0000-7000-8000-0000000000a1';
const OTHER_TEAM_GROUP = '01a22cb0-0000-7000-8000-0000000000a2';
const TEAM_ID = '01a22cb0-0000-7000-8000-0000000000f1';

function createTestApp(users: Partial<InternalUserRepository> = {}) {
  const repository: InternalUserRepository = {
    recordSignIn: vi.fn(async () => TEST_USER_ID),
    findContext: vi.fn(async () => ({ userId: TEST_USER_ID, teamIds: [TEAM_ID] })),
    findTeamNames: vi.fn(async () => ({ [TEAM_ID]: 'Team A' })),
    ...users,
  };
  const app = createRouterTestApp(
    signInsRouter(repository, testAuthenticator, {
      issuer: ISSUER,
      teamParentGroups: { [PUBLISHERS]: 'publishing' },
    }),
  );
  return { app, repository };
}

const report = {
  name: 'Sam Taylor',
  teams: [{ groupId: TEAM_GROUP, name: 'Team A', parentGroupId: PUBLISHERS }],
};

describe(`POST ${SIGN_INS_PATH}`, () => {
  it('records the person and their team, and answers who they are to FPHD', async () => {
    const { app, repository } = createTestApp();

    const response = await request(app)
      .post(SIGN_INS_PATH)
      .set(
        'Authorization',
        await testAuthorization(['data-publisher'], [PUBLISHERS, TEAM_GROUP], { directory: true }),
      )
      .send(report);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      userId: TEST_USER_ID,
      roles: expect.arrayContaining(['Access', 'Indicator.Edit']),
      teams: [TEAM_ID],
      teamNames: { [TEAM_ID]: 'Team A' },
      scopes: ['access_as_user', 'Directory.Report'],
    });
    expect(repository.recordSignIn).toHaveBeenCalledWith({
      issuer: ISSUER,
      oid: expect.any(String),
      name: 'Sam Taylor',
      teams: [
        { groupId: TEAM_GROUP, name: 'Team A', parentGroupId: PUBLISHERS, type: 'publishing' },
      ],
    });
    expect(repository.findContext).toHaveBeenCalledWith(
      ISSUER,
      expect.any(String),
      [PUBLISHERS, TEAM_GROUP],
      [PUBLISHERS],
    );
  });

  it("ignores a team whose group isn't in the caller's own token", async () => {
    const { app, repository } = createTestApp();

    await request(app)
      .post(SIGN_INS_PATH)
      .set(
        'Authorization',
        await testAuthorization(['data-publisher'], [PUBLISHERS, TEAM_GROUP], { directory: true }),
      )
      .send({
        ...report,
        teams: [{ groupId: OTHER_TEAM_GROUP, name: 'Renamed', parentGroupId: PUBLISHERS }],
      });

    expect(repository.recordSignIn).toHaveBeenCalledWith(expect.objectContaining({ teams: [] }));
  });

  it("ignores a team whose parent isn't in the caller's own token", async () => {
    const { app, repository } = createTestApp();

    await request(app)
      .post(SIGN_INS_PATH)
      .set(
        'Authorization',
        await testAuthorization(['data-publisher'], [TEAM_GROUP], { directory: true }),
      )
      .send(report);

    expect(repository.recordSignIn).toHaveBeenCalledWith(expect.objectContaining({ teams: [] }));
  });

  it("ignores a team whose parent doesn't hold teams in this environment", async () => {
    const { app, repository } = createTestApp();

    await request(app)
      .post(SIGN_INS_PATH)
      .set(
        'Authorization',
        await testAuthorization(['data-publisher'], [TEST_PUBLISHERS, TEAM_GROUP], {
          directory: true,
        }),
      )
      .send({
        ...report,
        teams: [{ groupId: TEAM_GROUP, name: 'Team A', parentGroupId: TEST_PUBLISHERS }],
      });

    expect(repository.recordSignIn).toHaveBeenCalledWith(expect.objectContaining({ teams: [] }));
  });

  it('refuses a token without Directory.Report, recording nothing', async () => {
    const { app, repository } = createTestApp();

    const response = await request(app)
      .post(SIGN_INS_PATH)
      .set('Authorization', await testAuthorization(['data-publisher'], [TEAM_GROUP]))
      .send(report);

    expect(response.status).toBe(403);
    expect(repository.recordSignIn).not.toHaveBeenCalled();
  });

  it('refuses a token without Access, recording nothing', async () => {
    const { app, repository } = createTestApp();

    const response = await request(app)
      .post(SIGN_INS_PATH)
      .set('Authorization', await testAuthorization([], [TEAM_GROUP], { directory: true }))
      .send(report);

    expect(response.status).toBe(403);
    expect(repository.recordSignIn).not.toHaveBeenCalled();
  });

  it('refuses a report without a name, or with a team that has no group id', async () => {
    const { app, repository } = createTestApp();
    const authorization = await testAuthorization(['data-publisher'], [TEAM_GROUP], {
      directory: true,
    });

    for (const body of [
      { teams: [] },
      { name: 'Sam Taylor', teams: [{ name: 'Team A', parentGroupId: PUBLISHERS }] },
    ]) {
      const response = await request(app)
        .post(SIGN_INS_PATH)
        .set('Authorization', authorization)
        .send(body);

      expect(response.status).toBe(400);
    }
    expect(repository.recordSignIn).not.toHaveBeenCalled();
  });
});
