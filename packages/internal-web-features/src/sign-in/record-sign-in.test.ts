import { createFakeDirectory } from '@fphd/web-server/directory';
import { describe, expect, it, vi } from 'vitest';

import { createSignInRecorder } from './record-sign-in.ts';

const USER_ID = '01a22cb0-0000-7000-8000-00000000b001';
const TEAM_ID = '01a22cb0-0000-7000-8000-0000000000f1';
const PUBLISHERS = '01a22cb0-0000-7000-8000-000000000001';
const TEAM_GROUP = '01a22cb0-0000-7000-8000-0000000000a1';

const team = { groupId: TEAM_GROUP, name: 'Mental health', parentGroupId: PUBLISHERS };

function createRecorder() {
  const fetch = vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          userId: USER_ID,
          roles: ['Access', 'Indicator.Edit'],
          teams: [TEAM_ID],
          teamNames: { [TEAM_ID]: 'Mental health' },
          scopes: ['access_as_user', 'Directory.Report'],
        }),
        { status: 200 },
      ),
  );
  const directory = createFakeDirectory({ teams: [team], members: {} });
  return { fetch, record: createSignInRecorder({ apiUrl: 'http://api.test', directory, fetch }) };
}

// The page request's id, which the API logs the sign-in under.
const requestHeaders = { 'x-fphd-request-id': '019924a1-2c40-7000-8000-000000000001' };

const claims = {
  oid: 'oid-1',
  name: 'Sam Taylor',
  roles: ['Access'],
  groups: [PUBLISHERS, TEAM_GROUP],
};

describe('createSignInRecorder', () => {
  it("reports the teams among the ID token's groups, and answers who the API says they are", async () => {
    const { fetch, record } = createRecorder();

    const outcome = await record({ accessToken: 'token', claims, requestHeaders });

    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({
      ...requestHeaders,
      Authorization: 'Bearer token',
    });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      name: 'Sam Taylor',
      teams: [team],
    });
    expect(outcome).toEqual({
      user: {
        sub: USER_ID,
        roles: ['Access', 'Indicator.Edit'],
        teams: [TEAM_ID],
        teamNames: { [TEAM_ID]: 'Mental health' },
        name: 'Sam Taylor',
        webRoles: ['Access'],
      },
    });
  });

  it('refuses someone whose groups Entra left out because there are too many', async () => {
    const { fetch, record } = createRecorder();
    const { groups: _, ...withoutGroups } = claims;

    const outcome = await record({
      accessToken: 'token',
      claims: { ...withoutGroups, _claim_names: { groups: 'src1' } },
      requestHeaders,
    });

    expect(outcome).toEqual({ refused: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses someone without the web app's Access role", async () => {
    const { fetch, record } = createRecorder();

    expect(
      await record({ accessToken: 'token', claims: { ...claims, roles: [] }, requestHeaders }),
    ).toEqual({
      refused: true,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
