import type { TokenCredential } from '@azure/identity';

/** A team the person is in: an Entra group nested in a role group that holds teams. */
export interface DirectoryTeam {
  groupId: string;
  name: string;
  parentGroupId: string;
}

/** What internal-web asks Entra about people and groups. */
export interface Directory {
  /** The groups the person is a direct member of that are teams. */
  teamsForUser(oid: string): Promise<DirectoryTeam[]>;
  /** The object ids of the people who are direct members of the group. */
  memberIds(groupId: string): Promise<string[]>;
}

const GRAPH = 'https://graph.microsoft.com/v1.0';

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
}: {
  credential: TokenCredential;
  /** The role groups whose nested groups are teams in this environment. */
  parentGroupIds: readonly string[];
  fetch?: typeof fetch;
}): Directory {
  async function get<T>(path: string): Promise<T[]> {
    const token = await credential.getToken('https://graph.microsoft.com/.default');
    const items: T[] = [];
    let url: string | undefined = `${GRAPH}${path}`;

    while (url !== undefined) {
      const response = await fetchGraph(url, {
        headers: { Authorization: `Bearer ${token?.token}` },
      });

      if (!response.ok) throw new Error(`Microsoft Graph answered ${response.status} for ${path}`);

      const page = (await response.json()) as { value: T[]; '@odata.nextLink'?: string };
      items.push(...page.value);
      url = page['@odata.nextLink'];
    }

    return items;
  }

  return {
    // Each parent's child groups, and the person's own groups, so it's one call per parent and
    // one for the person, however many groups they're in.
    async teamsForUser(oid) {
      const [mine, ...children] = await Promise.all([
        get<GraphGroup>(
          `/users/${encodeURIComponent(oid)}/memberOf/microsoft.graph.group?$select=id`,
        ),
        ...parentGroupIds.map((parentGroupId) =>
          get<GraphGroup>(
            `/groups/${encodeURIComponent(parentGroupId)}/members/microsoft.graph.group?$select=id,displayName`,
          ),
        ),
      ]);
      const myGroupIds = new Set((mine ?? []).map(({ id }) => id));

      return parentGroupIds.flatMap((parentGroupId, index) =>
        (children[index] ?? []).flatMap((group) =>
          myGroupIds.has(group.id) && group.displayName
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
  /** Each person's teams, by their object id. */
  teams: Readonly<Record<string, readonly DirectoryTeam[]>>;
  /** Each group's members' object ids, by the group's id. */
  members: Readonly<Record<string, readonly string[]>>;
}): Directory {
  return {
    async teamsForUser(oid) {
      return [...(teams[oid] ?? [])];
    },
    async memberIds(groupId) {
      return [...(members[groupId] ?? [])];
    },
  };
}
