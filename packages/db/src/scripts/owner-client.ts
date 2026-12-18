import type postgres from 'postgres';

import { createPostgresClient } from '../client.ts';
import { resolveDbTls } from '../env.ts';
import { loadOwnerEnv } from './owner-env.ts';

// Test-harness connections run as the database owner role, like drizzle-kit and the
// operations CLI. `database` overrides POSTGRES_DB for maintenance and test targets.
// `max: 1` because `db migrate` binds its advisory lock to a single session.
export function createOwnerClient(database?: string): postgres.Sql {
  const env = loadOwnerEnv();
  return createPostgresClient(
    {
      host: env.DB_HOST,
      port: env.DB_PORT,
      database: database ?? env.POSTGRES_DB,
      user: env.POSTGRES_USER,
      password: env.POSTGRES_PASSWORD,
      ssl: resolveDbTls(env.APP_ENV, env.DB_TLS),
    },
    { max: 1, onnotice: () => {} },
  );
}
