import { createTestDb, type TestDb } from '@fphd/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readOwnSessions, terminateSession } from './sessions.ts';

let database: TestDb;

beforeAll(async () => {
  database = await createTestDb();
});

afterAll(async () => {
  await database?.drop();
});

describe('terminateSession', () => {
  it('ends another session of the same role and rolls back its transaction', async () => {
    await database.sql`CREATE TABLE stuck_write (id int)`;
    // Not ended here: postgres.js does not settle end() on a connection the server has closed,
    // and drop() gives up on each client after five seconds.
    const other = database.connect();
    // One simple-protocol query rather than sql.begin: postgres.js tries to roll back a
    // transaction it started after its connection is ended, and fails writing to the closed socket.
    const stuck = other
      .unsafe('BEGIN; INSERT INTO stuck_write VALUES (1); SELECT pg_sleep(30)')
      .then(
        () => 'finished',
        () => 'ended',
      );
    await new Promise((resolve) => setTimeout(resolve, 300));

    const sessions = await readOwnSessions(database.sql);
    const sleeper = sessions.find(({ query }) => query?.includes('pg_sleep'));
    expect(sleeper).toMatchObject({ state: 'active' });
    expect(sleeper?.transactionSeconds).toBeGreaterThan(0);

    expect(await terminateSession(database.sql, sleeper?.pid ?? 0)).toBe(true);
    expect(await stuck).toBe('ended');
    const [{ count } = { count: -1 }] = await database.sql<{ count: number }[]>`
      SELECT count(*)::int AS count FROM stuck_write
    `;
    expect(count).toBe(0);
    expect((await readOwnSessions(database.sql)).some(({ pid }) => pid === sleeper?.pid)).toBe(
      false,
    );
  });

  it('counts a session that has already gone as ended', async () => {
    expect(await terminateSession(database.sql, 2_000_000_000)).toBe(true);
  });

  it('leaves database console sessions out', async () => {
    const consoleSession = database.connect({ max: 1 });
    const [{ pid } = { pid: -1 }] = await consoleSession<{ pid: number }[]>`
      SELECT pg_backend_pid() AS pid, set_config('application_name', 'fphd-console', false)
    `;

    expect((await readOwnSessions(database.sql)).map((session) => session.pid)).not.toContain(pid);
    await consoleSession.end();
  });

  it('does not list its own session', async () => {
    const [{ pid } = { pid: -1 }] = await database.sql<{ pid: number }[]>`
      SELECT pg_backend_pid() AS pid
    `;
    expect((await readOwnSessions(database.sql)).map((session) => session.pid)).not.toContain(pid);
  });
});
