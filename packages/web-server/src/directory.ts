import type { TokenCredential } from '@azure/identity';

/** A team the person is in: an Entra group nested in a role group that holds teams. */
export interface DirectoryTeam {
  groupId: string;
  name: string;
  parentGroupId: string;
}

/** What internal-web asks Entra about people and groups. */
export interface Directory {
  /** Which of these groups, the ones in a person's ID token, are teams, with their names. */
  teamsAmong(groupIds: readonly string[]): Promise<DirectoryTeam[]>;
  /** The object ids of the people who are direct members of the group. */
  memberIds(groupId: string): Promise<string[]>;
}

const GRAPH = 'https://graph.microsoft.com/v1.0';

const DEFAULT_TIMEOUT_MS = 10_000;

interface GraphGroup {
  id: string;
  displayName?: string | null;
}

/**
 * Asks Microsoft Graph, as internal-web itself, with `GroupMember.Read.All`. A deployed app signs
 * in with its own credential, and a local app with the developer's Azure CLI sign-in, because the
 * local registration has none.
 */
export function createGraphDirectory({
  credential,
  parentGroupIds,
  fetch: fetchGraph = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: {
  credential: TokenCredential;
  /** The role groups whose nested groups are teams in this environment. */
  parentGroupIds: readonly string[];
  fetch?: typeof fetch;
  /** How long a list may take, over all its pages, before it fails rather than hold a page open. */
  timeoutMs?: number;
}): Directory {
  async function get<T>(path: string): Promise<T[]> {
    const signal = AbortSignal.timeout(timeoutMs);
    const token = await credential.getToken('https://graph.microsoft.com/.default', {
      abortSignal: signal,
    });
    const items: T[] = [];
    let url: string | undefined = `${GRAPH}${path}`;

    while (url !== undefined) {
      const response = await fetchGraph(url, {
        headers: { Authorization: `Bearer ${token?.token}` },
        signal,
      });

      if (!response.ok) throw new Error(`Microsoft Graph answered ${response.status} for ${path}`);

      const page = (await response.json()) as { value: T[]; '@odata.nextLink'?: string };
      items.push(...page.value);
      url = page['@odata.nextLink'];
    }

    return items;
  }

  return {
    // One call for each parent's child groups, however many groups the person is in. Listing a
    // person's own groups, with memberOf, needs Directory.Read.All as an application, which
    // GroupMember.Read.All doesn't cover, so their groups come from their ID token instead.
    async teamsAmong(groupIds) {
      const mine = new Set(groupIds);
      const children = await Promise.all(
        parentGroupIds.map((parentGroupId) =>
          get<GraphGroup>(
            `/groups/${encodeURIComponent(parentGroupId)}/members/microsoft.graph.group?$select=id,displayName`,
          ),
        ),
      );

      return parentGroupIds.flatMap((parentGroupId, index) =>
        (children[index] ?? []).flatMap((group) =>
          mine.has(group.id) && group.displayName
            ? [{ groupId: group.id, name: group.displayName, parentGroupId }]
            : [],
        ),
      );
    },
    async memberIds(groupId) {
      const members = await get<{ id: string }>(
        `/groups/${encodeURIComponent(groupId)}/members/microsoft.graph.user?$select=id`,
      );
      return members.map(({ id }) => id);
    },
  };
}

/** A directory of fixed people and groups, for local development and tests without Entra. */
export function createFakeDirectory({
  teams,
  members,
}: {
  /** The groups that are teams. */
  teams: readonly DirectoryTeam[];
  /** Each group's members' object ids, by the group's id. */
  members: Readonly<Record<string, readonly string[]>>;
}): Directory {
  return {
    async teamsAmong(groupIds) {
      return teams.filter(({ groupId }) => groupIds.includes(groupId));
    },
    async memberIds(groupId) {
      return [...(members[groupId] ?? [])];
    },
  };
}
