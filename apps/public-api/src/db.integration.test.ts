import { createTestDb } from '@fphd/db/testing';
import { afterAll, describe, expect, it } from 'vitest';

// config.ts parses the environment when it is first imported, so POSTGRES_DB must name this
// file's own test database before db.ts, which imports config.ts, is imported. The global test
// setup has already loaded the repository's .env file.
const testDb = await createTestDb({ template: 'core' });
process.env.POSTGRES_DB = testDb.name;

const { db } = await import('./db.ts');

afterAll(async () => {
  await testDb.drop();
});

describe('public API database connection', () => {
  it('connects as the public_api role, names itself and limits statements to 10 seconds', async () => {
    const [row] = await db.$client<{ user: string; application: string; timeout: string }[]>`
      SELECT current_user AS user,
        current_setting('application_name') AS application,
        current_setting('statement_timeout') AS timeout`;
    expect(row).toEqual({ user: 'public_api', application: 'fphd-public-api', timeout: '10s' });
  });
});
