import { type Database, schema } from '@fphd/db';
import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';

const { appUser, team } = schema;

/** A team the signed-in person is in, as Entra describes it. */
interface ReportedTeam {
  groupId: string;
  name: string;
  parentGroupId: string;
  type: schema.TeamType;
}

export interface SignIn {
  /** The issuer of the person's token, which with `oid` identifies them. */
  issuer: string;
  oid: string;
  /** Their name, from their ID token. */
  name: string;
  /** Their teams, whose names and parents FPHD's copy takes. */
  teams: readonly ReportedTeam[];
}

/**
 * Records a sign-in: creates or updates the person's `app_user` row, with their name and when
 * they signed in, and creates or updates their teams' rows by group id. Answers their `app_user`
 * id.
 */
export async function recordSignIn(
  db: Database,
  { issuer, oid, name, teams }: SignIn,
): Promise<string> {
  return db.transaction(async (tx) => {
    const now = new Date();
    // In the same order every time, so that two sign-ins sharing teams lock their rows in the same
    // order and can't deadlock.
    const sorted = [...teams].sort((a, b) => a.groupId.localeCompare(b.groupId));

    for (const reported of sorted) {
      await tx
        .insert(team)
        .values({
          name: reported.name,
          entraGroupId: reported.groupId,
          type: reported.type,
          parentGroupId: reported.parentGroupId,
          refreshedAt: now,
        })
        .onConflictDoUpdate({
          target: team.entraGroupId,
          set: {
            name: reported.name,
            type: reported.type,
            parentGroupId: reported.parentGroupId,
            refreshedAt: now,
            updatedAt: now,
          },
        });
    }

    const [row] = await tx
      .insert(appUser)
      .values({
        displayName: name,
        kind: 'person',
        oidcIssuer: issuer,
        oidcSubject: oid,
        lastSignedInAt: now,
      })
      .onConflictDoUpdate({
        target: [appUser.oidcIssuer, appUser.oidcSubject],
        set: { displayName: name, lastSignedInAt: now, updatedAt: now },
      })
      .returning({ id: appUser.id });
    if (row === undefined) throw new Error('Recording a sign-in returned no app_user row');
    return row.id;
  });
}

/**
 * The `app_user` ids of the people with these Entra object ids. It leaves out anyone FPHD has no
 * row for, because they have never signed in.
 */
export async function findUserIds(
  db: Database,
  issuer: string,
  oids: readonly string[],
): Promise<string[]> {
  if (oids.length === 0) return [];

  const rows = await db
    .select({ id: appUser.id })
    .from(appUser)
    .where(and(eq(appUser.oidcIssuer, issuer), inArray(appUser.oidcSubject, [...oids])));

  return rows.map(({ id }) => id);
}

/** The names of the teams with these ids, by id. */
export async function findTeamNames(
  db: Database,
  teamIds: readonly string[],
): Promise<Record<string, string>> {
  if (teamIds.length === 0) return {};

  const rows = await db
    .select({ id: team.id, name: team.name })
    .from(team)
    .where(inArray(team.id, [...teamIds]));

  return Object.fromEntries(rows.map(({ id, name }) => [id, name]));
}

/** Who a known person is to FPHD: their `app_user` id, and the ids of the teams they're in. */
export interface UserContext {
  userId: string;
  teamIds: string[];
}

/**
 * The person with this issuer and `oid`, and which of `groupIds` are FPHD's teams whose parent is
 * one of `parentGroupIds`, the role groups that hold teams in this environment. Undefined for
 * someone FPHD has no row for.
 */
export async function findUserContext(
  db: Database,
  issuer: string,
  oid: string,
  groupIds: readonly string[],
  parentGroupIds: readonly string[],
): Promise<UserContext | undefined> {
  // One statement, with the teams as a subquery, because internal-api runs it on every request.
  const teamIds: SQL<string[]> =
    groupIds.length === 0 || parentGroupIds.length === 0
      ? sql<string[]>`'{}'::uuid[]`
      : sql<string[]>`coalesce((${db
          .select({ ids: sql`array_agg(${team.id} order by ${team.name}, ${team.id})` })
          .from(team)
          .where(
            and(
              inArray(team.entraGroupId, [...groupIds]),
              inArray(team.parentGroupId, [...parentGroupIds]),
            ),
          )}), '{}'::uuid[])`;

  const [user] = await db
    .select({ id: appUser.id, teamIds })
    .from(appUser)
    .where(and(eq(appUser.oidcIssuer, issuer), eq(appUser.oidcSubject, oid)));

  return user === undefined ? undefined : { userId: user.id, teamIds: user.teamIds };
}
