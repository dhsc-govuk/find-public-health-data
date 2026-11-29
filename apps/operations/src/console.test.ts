import { describe, expect, it } from 'vitest';

import { psqlEnvironment } from './console.ts';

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
