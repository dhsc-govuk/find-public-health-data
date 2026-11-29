import { spawn } from 'node:child_process';

import { entraTokenPassword } from '@fphd/db';

import type { CommandContext } from './commands.ts';
import type { Config } from './load-config.ts';

/**
 * Shown in `pg_stat_activity`, so a console session can be told from a job's, which sign in as
 * the same role. `db terminate-sessions` leaves sessions with this name alone.
 */
const APPLICATION_NAME = 'fphd-console';

/**
 * The libpq environment for a `psql` session on the configured database. With TLS on, `psql`
 * verifies the server's certificate and host name against the system's CA store, as the
 * postgres.js clients do against Node's.
 */
export function psqlEnvironment(db: Config['db'], password: string): Record<string, string> {
  return {
    PGHOST: db.host,
    PGPORT: String(db.port),
    PGDATABASE: db.database,
    PGUSER: db.user,
    PGPASSWORD: password,
    PGAPPNAME: APPLICATION_NAME,
    ...(db.ssl ? { PGSSLMODE: 'verify-full', PGSSLROOTCERT: 'system' } : { PGSSLMODE: 'disable' }),
  };
}

/**
 * Opens an interactive `psql` session as the configured login, for use in the database console
 * container, which runs as the operations job's identity. Under Entra the password is a token
 * from that managed identity. A token
 * is checked only when a connection opens, so a long session stays connected, but `\c` after
 * about an hour fails: quit and run the command again.
 */
export async function openConsole({ config, logger }: CommandContext): Promise<void> {
  const password =
    'entraClientId' in config.db
      ? await entraTokenPassword(config.db.entraClientId)()
      : config.db.password;

  logger.info({ user: config.db.user, database: config.db.database }, 'Opening psql');
  const code = await runInteractive('psql', psqlEnvironment(config.db, password));
  if (code !== 0) throw new Error(`psql exited with code ${code}`);
}

/**
 * Runs a program on this terminal and resolves with its exit code. Ctrl-C reaches every
 * process on the terminal, so this process ignores it while the program runs: in `psql` it
 * cancels the current statement, and it must not end the CLI underneath.
 */
async function runInteractive(
  program: string,
  environment: Record<string, string>,
): Promise<number> {
  const ignore = () => {};
  process.on('SIGINT', ignore);
  try {
    return await new Promise<number>((resolve, reject) => {
      const child = spawn(program, [], {
        stdio: 'inherit',
        // biome-ignore lint/style/noProcessEnv: psql needs the container's PATH, HOME and TERM beside its own variables
        env: { ...process.env, ...environment },
      });
      child.on('error', reject);
      child.on('exit', (code) => resolve(code ?? 1));
    });
  } finally {
    process.off('SIGINT', ignore);
  }
}
