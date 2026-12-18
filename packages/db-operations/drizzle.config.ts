import { resolveDbTls } from '@fphd/db';
import { loadOwnerEnv } from '@fphd/db/owner-env';
import { defineConfig } from 'drizzle-kit';

// drizzle-kit connects as the owner login.
const env = loadOwnerEnv();

export default defineConfig({
  dialect: 'postgresql',
  schema: '../db/src/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  dbCredentials: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.POSTGRES_USER,
    password: env.POSTGRES_PASSWORD,
    database: env.POSTGRES_DB,
    ssl: resolveDbTls(env.APP_ENV, env.DB_TLS),
  },
});
