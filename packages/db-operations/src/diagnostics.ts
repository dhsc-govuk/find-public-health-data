import { createDbFromTransaction } from '@fphd/db';
import { READ_MODEL_TABLES, replaceReadModelRows } from '@fphd/internal-read-models';
import type postgres from 'postgres';

/** A statement another session is running, as `pg_stat_activity` reports it. */
export interface RunningStatement {
  pid: number;
  user: string | null;
  application: string | null;
  state: string | null;
  waitEventType: string | null;
  waitEvent: string | null;
  transactionSeconds: number | null;
  statementSeconds: number | null;
  blockedBy: number[];
  query: string | null;
}

/** Planner and size figures for one table, so stale statistics show next to a slow plan. */
export interface TableStats {
  table: string;
  liveRows: number;
  deadRows: number;
  lastAnalyze: string | null;
  lastAutoanalyze: string | null;
  totalBytes: number;
}

/** One write a read-model refresh would make, with the plan Postgres chose for it. */
export interface ExplainedStatement {
  statement: string;
  plan: string[];
}

/** The tables a read-model rebuild reads from most, and the tables it writes. */
const DIAGNOSED_TABLES = [
  'observation',
  'observation_dimension',
  'observation_note',
  'observation_superseded',
  'indicator',
  'indicator_version',
  'indicator_version_batch',
  'area',
  'dimension_type',
  'dimension_value',
  'dimension_value_age_range',
  ...READ_MODEL_TABLES,
] as const;

/** Longer statements are cut so a log line stays readable. */
const QUERY_TEXT_LIMIT = 4000;

/**
 * Other sessions' statements in this database that are not idle. Query text shows only for
 * sessions of the same role unless the role is a member of `pg_read_all_stats`.
 */
export async function readRunningStatements(sql: postgres.Sql): Promise<RunningStatement[]> {
  const rows = await sql<RunningStatement[]>`
    SELECT pid,
      usename AS "user",
      application_name AS application,
      state,
      wait_event_type AS "waitEventType",
      wait_event AS "waitEvent",
      extract(epoch FROM now() - xact_start)::float8 AS "transactionSeconds",
      extract(epoch FROM now() - query_start)::float8 AS "statementSeconds",
      pg_blocking_pids(pid) AS "blockedBy",
      left(query, ${QUERY_TEXT_LIMIT}) AS query
    FROM pg_stat_activity
    WHERE datname = current_database()
      AND pid <> pg_backend_pid()
      AND backend_type = 'client backend'
      AND state IS DISTINCT FROM 'idle'
    ORDER BY query_start
  `;
  return rows;
}

/** A table a diagnostic reads was locked against it for longer than its lock timeout. */
export class TableLockedError extends Error {}

/**
 * Runs diagnostic reads in a read-only transaction that gives up on a lock after
 * `lockTimeout`. A dead job can leave a session holding a lock that blocks even reads, such
 * as an import's `TRUNCATE`, and a diagnostic stuck behind it would report nothing.
 */
async function readWithLockTimeout<T>(
  sql: postgres.Sql,
  lockTimeout: string,
  read: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  try {
    // postgres.js types the result as an unwrapped promise array; `read` returns plain rows.
    return (await sql.begin('read only', async (tx) => {
      await tx`SELECT set_config('lock_timeout', ${lockTimeout}, true)`;
      return read(tx);
    })) as T;
  } catch (error) {
    if (!isLockTimeout(error)) throw error;
    throw new TableLockedError(
      `A table this reads has been locked by another session for over ${lockTimeout}; the running statements show which`,
      { cause: error },
    );
  }
}

/** Sizing a table takes a lock on it, so this gives up quickly when another session holds one. */
export function readTableStats(
  sql: postgres.Sql,
  { lockTimeout = '5s' } = {},
): Promise<TableStats[]> {
  return readWithLockTimeout(
    sql,
    lockTimeout,
    (tx) => tx<TableStats[]>`
    SELECT relname AS "table",
      n_live_tup::float8 AS "liveRows",
      n_dead_tup::float8 AS "deadRows",
      last_analyze::text AS "lastAnalyze",
      last_autoanalyze::text AS "lastAutoanalyze",
      pg_total_relation_size(relid)::float8 AS "totalBytes"
    FROM pg_stat_user_tables
    WHERE schemaname = 'public' AND relname = ANY(${DIAGNOSED_TABLES as unknown as string[]})
    ORDER BY relname
  `,
  );
}

/**
 * The id of the indicator with this UUID or short id, or undefined if there is none. A short id
 * is what the rebuild progress lines and Fingertips show, so either is accepted.
 */
export async function findIndicatorId(
  sql: postgres.Sql,
  indicator: string,
  { lockTimeout = '5s' } = {},
): Promise<string | undefined> {
  const [row] = await readWithLockTimeout(sql, lockTimeout, (tx) =>
    /^[0-9]+$/.test(indicator)
      ? tx<{ id: string }[]>`SELECT id FROM indicator WHERE short_id = ${Number(indicator)}`
      : tx<{ id: string }[]>`SELECT id FROM indicator WHERE id = ${indicator}`,
  );
  return row?.id;
}

const WRITE_STATEMENT = /^\s*(?:insert|update|delete)\b/i;
const WRITE_AFTER_CTES = /^\s*with\b[\s\S]*\)\s*(?:insert|update|delete)\s/i;

/**
 * Explains the statements a read-model refresh of one indicator would write, without writing
 * anything. The refresh runs against a client that turns each write into a plain `EXPLAIN`,
 * which plans the statement but does not execute it. Its reads run as normal, because later
 * statements depend on what they return. The transaction is read-only, so a write this
 * misses fails rather than changing data.
 *
 * A rebuild in progress holds a lock on the read-model tables that `EXPLAIN` waits for, so
 * `lockTimeout` should be short. `statementTimeout` bounds the reads, which do execute.
 */
export async function explainIndicatorReadModels(
  sql: postgres.Sql,
  indicatorId: string,
  onPlan: (explained: ExplainedStatement) => void,
  { statementTimeout = '5min', lockTimeout = '5s' } = {},
): Promise<number> {
  let explained = 0;
  await sql.begin('read only', async (tx) => {
    await tx`SELECT set_config('statement_timeout', ${statementTimeout}, true)`;
    await tx`SELECT set_config('lock_timeout', ${lockTimeout}, true)`;
    const explaining = Object.create(tx, {
      unsafe: {
        value: (query: string, params?: unknown[], options?: postgres.UnsafeQueryOptions) => {
          if (!WRITE_STATEMENT.test(query) && !WRITE_AFTER_CTES.test(query)) {
            return tx.unsafe(query, params as postgres.ParameterOrJSON<never>[], options);
          }
          const pending = tx
            .unsafe(`EXPLAIN ${query}`, params as postgres.ParameterOrJSON<never>[], options)
            .then((rows) => {
              // Reported as each plan arrives, so a read that times out later keeps the plans
              // already made.
              onPlan({ statement: query, plan: rows.map((row) => String(row['QUERY PLAN'])) });
              explained += 1;
              return [];
            });
          // Drizzle reads a returning statement's rows through `.values()`.
          return Object.assign(pending, { values: () => pending });
        },
      },
    }) as postgres.TransactionSql;
    try {
      await replaceReadModelRows(createDbFromTransaction(explaining), indicatorId);
    } catch (error) {
      if (!isLockTimeout(error)) throw error;
      throw new Error(
        'The read-model tables are locked, most likely by a rebuild in progress; explain once it has finished',
        { cause: error },
      );
    }
  });
  return explained;
}

/** Drizzle wraps the driver's error, so the Postgres code can be one level down. */
function isLockTimeout(error: unknown): boolean {
  const code = (value: unknown) =>
    typeof value === 'object' && value !== null && 'code' in value ? value.code : undefined;
  return (
    code(error) === LOCK_NOT_AVAILABLE ||
    (error instanceof Error && code(error.cause) === LOCK_NOT_AVAILABLE)
  );
}

const LOCK_NOT_AVAILABLE = '55P03';
