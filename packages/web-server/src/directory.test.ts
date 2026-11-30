import type { TokenCredential } from '@azure/identity';
import { describe, expect, it, vi } from 'vitest';

import { createFakeDirectory, createGraphDirectory } from './directory.ts';

const PUBLISHERS = 'publishers';
const credential: TokenCredential = {
  getToken: async () => ({ token: 'graph-token', expiresOnTimestamp: Date.now() + 60_000 }),
};

function graph(answers: Record<string, unknown>) {
  return vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    const path = String(url).replace('https://graph.microsoft.com/v1.0', '');
    const answer = answers[path];
    return answer === undefined
      ? new Response('{}', { status: 404 })
      : new Response(JSON.stringify(answer), { status: 200 });
  });
}

describe('createGraphDirectory', () => {
  it("finds the person's groups whose parent holds teams, with their names", async () => {
    const fetch = graph({
      '/users/oid-1/memberOf/microsoft.graph.group?$select=id,displayName': {
        value: [
          { id: PUBLISHERS, displayName: 'Data publishers' },
          { id: 'team-1', displayName: 'Mental health' },
          { id: 'other', displayName: 'Another organisation’s group' },
        ],
      },
      '/groups/team-1/memberOf/microsoft.graph.group?$select=id': { value: [{ id: PUBLISHERS }] },
      '/groups/other/memberOf/microsoft.graph.group?$select=id': { value: [] },
    });
    const directory = createGraphDirectory({ credential, parentGroupIds: [PUBLISHERS], fetch });

    expect(await directory.teamsForUser('oid-1')).toEqual([
      { groupId: 'team-1', name: 'Mental health', parentGroupId: PUBLISHERS },
    ]);
    expect(fetch.mock.calls[0]?.[1]).toEqual({ headers: { Authorization: 'Bearer graph-token' } });
  });

  it("follows Graph's pages of a group's members", async () => {
    const fetch = graph({
      '/groups/reviewers/members/microsoft.graph.user?$select=id': {
        value: [{ id: 'oid-1' }],
        '@odata.nextLink': 'https://graph.microsoft.com/v1.0/page-2',
      },
      '/page-2': { value: [{ id: 'oid-2' }] },
    });
    const directory = createGraphDirectory({ credential, parentGroupIds: [], fetch });

    expect(await directory.memberIds('reviewers')).toEqual(['oid-1', 'oid-2']);
  });

  it('fails loudly when Graph refuses', async () => {
    const directory = createGraphDirectory({ credential, parentGroupIds: [], fetch: graph({}) });

    await expect(directory.memberIds('reviewers')).rejects.toThrow(/answered 404/);
  });
});

describe('createFakeDirectory', () => {
  it('answers from the people and groups it was given', async () => {
    const team = { groupId: 'team-1', name: 'Team A', parentGroupId: PUBLISHERS };
    const directory = createFakeDirectory({
      teams: { 'oid-1': [team] },
      members: { reviewers: ['oid-2'] },
    });

    expect(await directory.teamsForUser('oid-1')).toEqual([team]);
    expect(await directory.teamsForUser('oid-9')).toEqual([]);
    expect(await directory.memberIds('reviewers')).toEqual(['oid-2']);
  });
});
