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
  it('names the groups from the token that are teams, listing only the parent groups', async () => {
    const fetch = graph({
      '/groups/publishers/members/microsoft.graph.group?$select=id,displayName': {
        value: [
          { id: 'team-1', displayName: 'Mental health' },
          { id: 'team-2', displayName: 'Someone else’s team' },
        ],
      },
    });
    const directory = createGraphDirectory({ credential, parentGroupIds: [PUBLISHERS], fetch });

    expect(await directory.teamsAmong([PUBLISHERS, 'team-1', 'other'])).toEqual([
      { groupId: 'team-1', name: 'Mental health', parentGroupId: PUBLISHERS },
    ]);
    // memberOf needs Directory.Read.All as an application, so it's never called.
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      headers: { Authorization: 'Bearer graph-token' },
    });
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

  it('gives up on Graph after the timeout', async () => {
    const fetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    const directory = createGraphDirectory({
      credential,
      parentGroupIds: [],
      fetch,
      timeoutMs: 10,
    });

    await expect(directory.memberIds('reviewers')).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});

describe('createFakeDirectory', () => {
  it('answers from the people and groups it was given', async () => {
    const team = { groupId: 'team-1', name: 'Team A', parentGroupId: PUBLISHERS };
    const directory = createFakeDirectory({ teams: [team], members: { reviewers: ['oid-2'] } });

    expect(await directory.teamsAmong(['team-1', 'other'])).toEqual([team]);
    expect(await directory.teamsAmong(['other'])).toEqual([]);
    expect(await directory.memberIds('reviewers')).toEqual(['oid-2']);
  });
});
