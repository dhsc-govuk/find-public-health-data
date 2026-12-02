import { createDb } from '@fphd/db';

import * as config from './config.ts';

// Connects as the public_api role. public-web stops waiting for an answer after 10 seconds, so a
// statement still running by then is cancelled rather than left holding a connection.
export const db = createDb(config.db, {
  applicationName: 'fphd-public-api',
  statementTimeoutMs: 10_000,
});
