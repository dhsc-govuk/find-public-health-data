import { EventEmitter } from 'node:events';

import { createLogger } from '@fphd/logger';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CommandContext } from './commands.ts';
import { openConsole, psqlEnvironment } from './console.ts';
import type { Config } from './load-config.ts';

const mocks = vi.hoisted(() => ({ spawn: vi.fn(), token: vi.fn() }));

vi.mock('node:child_process', () => ({ spawn: mocks.spawn }));
vi.mock('@fphd/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@fphd/db')>()),
  entraTokenPassword: (clientId: string) => () => mocks.token(clientId),
}));

afterEach(() => vi.clearAllMocks());

describe('psqlEnvironment', () => {
  const db = {
    host: 'psql.example',
    port: 5432,
    database: 'fphd',
    user: 'id-db-console',
    entraClientId: '11111111-1111-1111-1111-111111111111',
    ssl: true,
  };

  it('verifies the server against the system CA store when TLS is on', () => {
    expect(psqlEnvironment(db, 'a-token')).toEqual({
      PGHOST: 'psql.example',
      PGPORT: '5432',
      PGDATABASE: 'fphd',
      PGUSER: 'id-db-console',
      PGPASSWORD: 'a-token',
      PGAPPNAME: 'fphd-console',
      PGSSLMODE: 'verify-full',
      PGSSLROOTCERT: 'system',
    });
  });

  it('turns TLS off for a local database', () => {
    const local = psqlEnvironment({ ...db, ssl: false }, 'a-password');

    expect(local.PGSSLMODE).toBe('disable');
    expect(local).not.toHaveProperty('PGSSLROOTCERT');
  });
});

describe('openConsole', () => {
  const entraDb = {
    host: 'psql.example',
    port: 5432,
    database: 'fphd',
    user: 'id-ops',
    entraClientId: '11111111-1111-1111-1111-111111111111',
    ssl: true,
  };
  const logger = createLogger({ name: 'operations-test', level: 'silent' });
  const context = (db: Config['db']) => ({ config: { db } as Config, logger }) as CommandContext;

  /** A psql stand-in that ends as given once it has been started. */
  function psqlEnds(code: number | null, signal: NodeJS.Signals | null = null) {
    mocks.spawn.mockImplementation(() => {
      const child = new EventEmitter();
      setImmediate(() => child.emit('exit', code, signal));
      return child;
    });
  }

  it("starts psql on this terminal with the managed identity's token as its password", async () => {
    mocks.token.mockResolvedValue('a-token');
    psqlEnds(0);

    await openConsole(context(entraDb));

    expect(mocks.token).toHaveBeenCalledWith(entraDb.entraClientId);
    const [program, args, options] = mocks.spawn.mock.calls[0] ?? [];
    expect(program).toBe('psql');
    expect(args).toEqual([]);
    expect(options).toMatchObject({
      stdio: 'inherit',
      env: { PGPASSWORD: 'a-token', PGUSER: 'id-ops', PGSSLMODE: 'verify-full' },
    });
  });

  it('uses the configured password locally, without fetching a token', async () => {
    psqlEnds(0);

    const { entraClientId: _, ...connection } = entraDb;
    await openConsole(context({ ...connection, password: 'pw', ssl: false }));

    expect(mocks.token).not.toHaveBeenCalled();
    expect(mocks.spawn.mock.calls[0]?.[2]).toMatchObject({ env: { PGPASSWORD: 'pw' } });
  });

  it('fails with the exit code when psql exits with an error', async () => {
    mocks.token.mockResolvedValue('a-token');
    psqlEnds(2);

    await expect(openConsole(context(entraDb))).rejects.toThrow('psql exited with code 2');
  });

  it('names the signal when psql is killed', async () => {
    mocks.token.mockResolvedValue('a-token');
    psqlEnds(null, 'SIGKILL');

    await expect(openConsole(context(entraDb))).rejects.toThrow('psql was ended by SIGKILL');
  });

  it('stops ignoring Ctrl-C once psql has ended', async () => {
    mocks.token.mockResolvedValue('a-token');
    psqlEnds(0);
    const before = process.listenerCount('SIGINT');

    await openConsole(context(entraDb));

    expect(process.listenerCount('SIGINT')).toBe(before);
  });
});
