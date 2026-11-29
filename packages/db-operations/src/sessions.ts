import type postgres from 'postgres';

/** A session that belongs to the same login role as the caller, as `pg_stat_activity` reports it. */
export interface OwnSession {
  pid: number;
  application: string | null;
  state: string | null;
  transactionSeconds: number | null;
  statementSeconds: number | null;
  query: string | null;
}

/** Longer statements are cut so a log line stays readable. */
const QUERY_TEXT_LIMIT = 4000;

/** How long to wait for each session to exit before reporting that it has not. */
const TERMINATE_WAIT_MILLISECONDS = 60_000;

/**
 * The database console's `psql` sessions set this application name. They sign in as the
 * operations job's role too, but belong to a person, so they are left alone.
 */
export const CONSOLE_APPLICATION_NAME = 'fphd-console';

/**
 * The other sessions in this database that logged in as the same role as this one, apart from
 * database console sessions. A role can end its own sessions without `pg_signal_backend`, so
 * this needs no extra grant.
 */
export async function readOwnSessions(sql: postgres.Sql): Promise<OwnSession[]> {
  return sql<OwnSession[]>`
    SELECT pid,
      application_name AS application,
      state,
      extract(epoch FROM now() - xact_start)::float8 AS "transactionSeconds",
      extract(epoch FROM now() - query_start)::float8 AS "statementSeconds",
      left(query, ${QUERY_TEXT_LIMIT}) AS query
    FROM pg_stat_activity
    WHERE datname = current_database()
      AND usename = session_user
      AND pid <> pg_backend_pid()
      AND backend_type = 'client backend'
      AND application_name IS DISTINCT FROM ${CONSOLE_APPLICATION_NAME}
    ORDER BY backend_start
  `;
}

/**
 * Ends one session and waits for it to exit, so its transaction has rolled back and its locks
 * are released by the time this returns true. A session that had already gone counts as ended.
 * Returns false only if the session was still there when the wait ran out.
 */
export async function terminateSession(
  sql: postgres.Sql,
  pid: number,
  waitMilliseconds = TERMINATE_WAIT_MILLISECONDS,
): Promise<boolean> {
  const [row] = await sql<{ terminated: boolean }[]>`
    SELECT pg_terminate_backend(${pid}::int, ${waitMilliseconds}::bigint) AS terminated
  `;
  if (row?.terminated) return true;
  const [remaining] = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_stat_activity WHERE pid = ${pid}
  `;
  return remaining?.count === 0;
}
