import type { SqlClient } from '@fphd/db';
import { createTestDb, loadOwnerEnv, type TestDb } from '@fphd/db/testing';
import { assertCoreDataPresent } from '@fphd/db-operations';
import { createLogger } from '@fphd/logger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { commands, resolveCommand } from './commands.ts';
import { importCoreData, reset, seedDummyData } from './db-commands.ts';
import { type Config, loadConfig } from './load-config.ts';

// The same settings the test databases' own connections use, so the configs built here
// point at the same database.
const env = loadOwnerEnv();

// Through loadConfig rather than hand-built, so these contexts cannot drift from the shape
// the real CLI passes. DB_TLS off explicitly: the deployed-env cases here still point at
// the local test database, which presents no certificate.
function testConfig(database: string, appEnv: string): Config {
  return loadConfig({
    APP_ENV: appEnv,
    DB_HOST: env.DB_HOST,
    DB_PORT: String(env.DB_PORT),
    DB_TLS: 'false',
    POSTGRES_DB: database,
    POSTGRES_USER: env.POSTGRES_USER,
    POSTGRES_PASSWORD: env.POSTGRES_PASSWORD,
  });
}

const logger = createLogger({ name: 'operations-test', level: 'silent' });

function testContext(sql: SqlClient, database: string, appEnv: string) {
  return { sql, config: testConfig(database, appEnv), logger };
}

let emptyDb: TestDb;
let emptySql: SqlClient;

beforeAll(async () => {
  emptyDb = await createTestDb();
  emptySql = emptyDb.sql;
});

afterAll(async () => {
  await emptyDb.drop();
});

async function count(sql: SqlClient, table: string): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM ${sql(table)}
  `;
  return row?.count ?? 0;
}

describe('db import-core-data (integration)', () => {
  it('loads topics and CI methods, audits nothing, is idempotent and runs in any environment', async () => {
    // 'production' deliberately: core data is required content, so the command must not
    // carry the dummy seed's environment gate.
    const context = testContext(emptySql, emptyDb.name, 'production');

    await importCoreData(context);
    const topics = await count(emptySql, 'topic');
    expect(topics).toBeGreaterThan(0);
    expect(await count(emptySql, 'ci_method')).toBeGreaterThan(0);
    expect(await count(emptySql, 'audit_log')).toBe(0);
    const before = await emptySql`SELECT id, updated_at::text AS updated_at FROM topic ORDER BY id`;

    await importCoreData(context);
    const after = await emptySql`SELECT id, updated_at::text AS updated_at FROM topic ORDER BY id`;
    expect([...after]).toEqual([...before]);
    // Both imports load all 1.5 million postcodes.
  }, 180_000);
});

describe('db seed-dummy-data (integration)', () => {
  it('refuses outside dev-class environments before touching anything', async () => {
    await expect(seedDummyData(testContext(emptySql, emptyDb.name, 'production'))).rejects.toThrow(
      /Refusing to seed/,
    );
  });

  it('points at db migrate when the database is unmigrated', async () => {
    const unmigrated = await createTestDb({ template: 'unmigrated' });
    const sql = unmigrated.sql;
    try {
      await expect(seedDummyData(testContext(sql, unmigrated.name, 'test'))).rejects.toThrow(
        /db migrate/,
      );
    } finally {
      await unmigrated.drop();
    }
  });

  // Explicit timeout: the template copy in the body queues behind the copy lock, like the
  // beforeAll copies the raised hookTimeout covers.
  it('refuses when core data has not been imported', async () => {
    const bare = await createTestDb();
    const sql = bare.sql;
    try {
      await expect(seedDummyData(testContext(sql, bare.name, 'test'))).rejects.toThrow(
        /import-core-data/,
      );
    } finally {
      await bare.drop();
    }
  }, 60_000);

  // The seeded template has been seeded once, so this seeds a second time. The seed is applied
  // as a data migration, so its ledger row must be replaced rather than refuse the second run.
  it('seeds a database that is already seeded', async () => {
    const seeded = await createTestDb({ template: 'seeded' });
    const sql = seeded.sql;
    try {
      const indicators = await count(sql, 'indicator');
      const observations = await count(sql, 'observation');

      await seedDummyData(testContext(sql, seeded.name, 'test'));

      expect(await sql`SELECT id, kind FROM data_migration`).toEqual([
        { id: 'seed', kind: 'baseline' },
      ]);
      expect(await count(sql, 'indicator')).toBe(indicators);
      expect(await count(sql, 'observation')).toBe(observations);
      expect(await count(sql, 'published.indicator')).toBe(indicators);
    } finally {
      await seeded.drop();
    }
  }, 300_000);

  it.each([
    {
      name: 'classifications are incomplete',
      statements: ["DELETE FROM classification WHERE dimension IN ('life_stage', 'framework')"],
      error:
        'Classifications are missing from the database — run `db import-core-data` before seeding',
    },
    {
      name: 'a classification has a different id',
      statements: ["UPDATE classification SET id = uuidv7() WHERE slug = 'life-stage-children'"],
      error:
        'Classifications are missing from the database — run `db import-core-data` before seeding',
    },
    {
      name: "a subtopic's name was taken before it was imported",
      statements: [
        'UPDATE subtopic SET id = uuidv7() WHERE id = (SELECT id FROM subtopic ORDER BY id LIMIT 1)',
      ],
      error:
        'Subtopics are missing from the database — run `db import-core-data` before seeding. ' +
        'If the import warns that it skipped a subtopic, rename or remove the subtopic that has ' +
        'its name, then import again',
    },
    {
      name: 'CI methods are missing',
      statements: ['DELETE FROM ci_method'],
      error: 'No CI methods in the database — run `db import-core-data` before seeding',
    },
    {
      name: 'data providers are missing',
      statements: ['DELETE FROM data_provider_source', 'DELETE FROM data_provider'],
      error: 'No data providers in the database — run `db import-core-data` before seeding',
    },
    {
      name: 'value types are incomplete',
      statements: ["DELETE FROM value_type WHERE name = 'Mean'"],
      error: 'Value types are missing from the database — run `db import-core-data` before seeding',
    },
    {
      name: 'comparator methods are incomplete',
      statements: ["DELETE FROM comparator_method WHERE name = 'Quintiles'"],
      error:
        'Comparator methods are missing from the database — run `db import-core-data` before seeding',
    },
    {
      name: 'a note type has a different id',
      statements: [
        'UPDATE note_type SET id = uuidv7() WHERE id = (SELECT id FROM note_type ORDER BY id LIMIT 1)',
      ],
      error: 'note_type core data is incomplete — run `db import-core-data`',
    },
  ])('refuses to seed when $name', async ({ statements, error }) => {
    const partial = await createTestDb({ template: 'core' });
    const sql = partial.sql;
    try {
      const context = testContext(sql, partial.name, 'test');
      await expect(assertCoreDataPresent(sql)).resolves.toBeUndefined();
      for (const statement of statements) await sql.unsafe(statement);
      await expect(seedDummyData(context)).rejects.toThrow(error);
    } finally {
      await partial.drop();
    }
  });
});

describe('db reset (integration)', () => {
  it('refuses in production', async () => {
    const context = testContext(emptySql, emptyDb.name, 'production');

    await expect(resolveCommand(['db', 'reset']).run(context)).rejects.toThrow(/Refusing to reset/);
  });

  it('resets production when the command allows it', async () => {
    const migrated = await createTestDb();
    try {
      const context = testContext(migrated.sql, migrated.name, 'production');

      await commands['db reset-production']?.run(context);
      expect(
        await migrated.sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
      ).toHaveLength(0);
    } finally {
      await migrated.drop();
    }
  });

  it('empties the database so that db migrate rebuilds it', async () => {
    const migrated = await createTestDb();
    const sql = migrated.sql;
    try {
      const context = testContext(sql, migrated.name, 'test');

      // Stand-ins for anything a future migration might create, of object kinds the old
      // per-kind sweep did not know: recreating the schema removes them by construction.
      await sql`CREATE FUNCTION reset_probe() RETURNS int LANGUAGE sql AS 'SELECT 1'`;
      await sql`CREATE AGGREGATE reset_probe_agg(int) (SFUNC = int4pl, STYPE = int)`;
      await sql`CREATE TYPE reset_probe_range AS RANGE (subtype = int4)`;

      await reset(context);
      expect(await sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`).toHaveLength(
        0,
      );
      expect(await sql`SELECT 1 FROM pg_proc WHERE proname LIKE 'reset_probe%'`).toHaveLength(0);
      expect(await sql`SELECT 1 FROM pg_type WHERE typname LIKE 'reset_probe%'`).toHaveLength(0);
      // Both extra schemas go: a published schema left behind fails the next CREATE SCHEMA.
      const [schemas] = await sql<{ drizzle: boolean; published: boolean }[]>`
          SELECT
            to_regnamespace('drizzle') IS NOT NULL AS drizzle,
            to_regnamespace('published') IS NOT NULL AS published
        `;
      expect(schemas?.drizzle).toBe(false);
      expect(schemas?.published).toBe(false);

      // The recreated public schema must match a freshly created database's: owned by
      // pg_database_owner, USAGE granted to PUBLIC (grantee 0) — the APIs connect through
      // that default, and nothing later in the rebuild would restore it.
      const [publicSchema] = await sql<{ owner: string; public_usage: boolean }[]>`
          SELECT
            pg_get_userbyid(nspowner) AS owner,
            EXISTS (
              SELECT 1 FROM aclexplode(nspacl) a
              WHERE a.grantee = 0 AND a.privilege_type = 'USAGE'
            ) AS public_usage
          FROM pg_namespace
          WHERE nspname = 'public'
        `;
      expect(publicSchema?.owner).toBe('pg_database_owner');
      expect(publicSchema?.public_usage).toBe(true);

      await resolveCommand(['db', 'migrate']).run(context);

      const [rebuilt] = await sql<{ indicator: boolean; published: boolean }[]>`
          SELECT
            to_regclass('public.indicator') IS NOT NULL AS indicator,
            to_regclass('published.indicator') IS NOT NULL AS published
        `;
      expect(rebuilt).toEqual({ indicator: true, published: true });
    } finally {
      await migrated.drop();
    }
  });
});
