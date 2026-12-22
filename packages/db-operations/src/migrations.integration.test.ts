import { createTestDb, type TestDb } from '@fphd/db/testing';
import type postgres from 'postgres';
import { beforeEach, describe, expect, it } from 'vitest';

import { readAppliedMigrations, readLocalMigrations } from './migration-status.ts';
import { migrateToLatest } from './migrations.ts';
import { migrateBefore } from './testing.ts';

// Must match MIGRATION_LOCK_KEY in migrations.ts. If it drifts, the lock test stops blocking
// and fails, rather than passing while asserting nothing.
const MIGRATION_LOCK_KEY = 0x6d696772;

let testDb: TestDb;
let sql: postgres.Sql;

// A database per test: two of these deliberately corrupt the migration bookkeeping, and a
// shared one would leave the rest asserting against wreckage.
beforeEach(async () => {
  testDb = await createTestDb();
  sql = testDb.sql;

  return async () => {
    await testDb.drop();
  };
});

async function advisoryLockWaiters(sql: postgres.Sql): Promise<number> {
  const rows = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_stat_activity
    WHERE datname = current_database()
      AND wait_event_type = 'Lock' AND wait_event = 'advisory'
  `;
  return rows[0]?.count ?? 0;
}

function poolOf(size: number): postgres.Sql {
  return testDb.connect({ max: size });
}

async function previewViews(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql<{ name: string }[]>`
    SELECT viewname AS name FROM pg_views WHERE schemaname = 'preview' ORDER BY viewname
  `;
  return rows.map(({ name }) => name);
}

describe('migrateToLatest', () => {
  it('is a no-op against a database already at the latest migration', async () => {
    await migrateToLatest(sql);

    expect(await readAppliedMigrations(sql)).toHaveLength(readLocalMigrations().length);
  });

  it('refuses a client that could run its statements on more than one session', async () => {
    await expect(migrateToLatest(poolOf(2))).rejects.toThrow(/max: 1/);
  });

  it('refuses a migration edited since it was applied', async () => {
    await sql`
      UPDATE drizzle.__drizzle_migrations SET hash = 'edited-since-it-was-applied'
      WHERE created_at = (SELECT max(created_at) FROM drizzle.__drizzle_migrations)
    `;

    await expect(migrateToLatest(sql)).rejects.toThrow(/tampered/);
  });

  // Drizzle's migrator applies anything newer than the single newest recorded row, so an
  // unrecorded older migration is passed over on every run without an error. Dropping all but
  // the newest row reproduces that shape against the real migrations folder.
  it('refuses a migration that would be silently passed over', async () => {
    await sql`
      DELETE FROM drizzle.__drizzle_migrations
      WHERE created_at < (SELECT max(created_at) FROM drizzle.__drizzle_migrations)
    `;

    await expect(migrateToLatest(sql)).rejects.toThrow(/skipped/);
  });

  it('waits for a migration already in progress rather than racing it', async () => {
    const holder = testDb.connect({ max: 1 });
    await holder`SELECT pg_advisory_lock(${MIGRATION_LOCK_KEY})`;

    let settled = false;
    const migrating = migrateToLatest(sql).then(() => {
      settled = true;
    });

    // Blocked, not merely slow: the migrator's session must show up waiting on the
    // advisory lock before the release half of the test means anything.
    await expect.poll(() => advisoryLockWaiters(holder)).toBeGreaterThan(0);
    expect(settled, 'migrated while another session held the lock').toBe(false);

    await holder`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`;
    await migrating;
    await holder.end();

    expect(settled).toBe(true);
  });

  it('releases the lock, so a later run is not blocked by an earlier one', async () => {
    await migrateToLatest(sql);
    await migrateToLatest(sql);

    const held = await sql<{ count: number }[]>`
      SELECT count(*)::int AS count FROM pg_locks
      WHERE locktype = 'advisory' AND objid = ${MIGRATION_LOCK_KEY}
        AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
    `;
    expect(held[0]?.count).toBe(0);
  });

  it('fails when a lock takes too long, leaves the preview views as they were, and can run again', async () => {
    const before = await previewViews(sql);
    const holder = testDb.connect({ max: 1 });
    try {
      await holder.begin(async (tx) => {
        await tx`LOCK TABLE preview.indicator IN ACCESS SHARE MODE`;
        await expect(migrateToLatest(sql, { lockTimeoutMs: 100 })).rejects.toMatchObject({
          code: '55P03',
        });
      });
    } finally {
      await holder.end();
    }

    expect(await previewViews(sql)).toEqual(before);
    await migrateToLatest(sql, { lockTimeoutMs: 100 });
    expect(await previewViews(sql)).toEqual(before);
  });

  // Every migration from 0133 on is pending, and 0133 runs first. Replacing published.observation
  // waits for the ACCESS SHARE lock held here, as a slow read would hold. Recreating the preview
  // views is not blocked by it. They read columns that 0132 adds, so they can't be recreated on a
  // database from before that.
  it('fails a pending migration that waits too long for a lock, and recreates the preview views', async () => {
    const unmigrated = await createTestDb({ template: 'unmigrated' });
    const holder = unmigrated.connect({ max: 1 });
    try {
      await migrateBefore(unmigrated.sql, '0133_read-version-batches');
      let lost: unknown;
      await holder.begin(async (tx) => {
        await tx`LOCK TABLE published.observation IN ACCESS SHARE MODE`;
        await expect(
          migrateToLatest(unmigrated.sql, {
            lockTimeoutMs: 100,
            onPreviewViewsLost: (error) => {
              lost = error;
            },
          }),
          // Drizzle's migrator wraps the Postgres error in its own.
        ).rejects.toMatchObject({ cause: { code: '55P03' } });
      });
      expect(lost).toBeUndefined();
      expect(await previewViews(unmigrated.sql)).toContain('indicator');

      await migrateToLatest(unmigrated.sql, { lockTimeoutMs: 100 });
      expect(await readAppliedMigrations(unmigrated.sql)).toHaveLength(
        readLocalMigrations().length,
      );
    } finally {
      await holder.end();
      await unmigrated.drop();
    }
  });

  it('resets the session settings it changes afterwards', async () => {
    await migrateToLatest(sql, { lockTimeoutMs: 100 });

    const settings = await sql<{ name: string; setting: string }[]>`
      SELECT name, setting FROM pg_settings
      WHERE name IN ('lock_timeout', 'client_connection_check_interval')
      ORDER BY name
    `;
    expect(settings).toEqual([
      { name: 'client_connection_check_interval', setting: '0' },
      { name: 'lock_timeout', setting: '0' },
    ]);
  });

  it('recreates a missing preview view when no migration is pending', async () => {
    await sql`DROP VIEW preview.indicator CASCADE`;

    await migrateToLatest(sql);

    expect(await previewViews(sql)).toContain('indicator');
  });
});
