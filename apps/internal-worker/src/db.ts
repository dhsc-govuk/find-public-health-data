import { createDb } from '@fphd/db';

import * as config from './config.ts';

// Connects as the internal_api role with its password. Under DB_AUTH=entra it connects instead as
// the worker's own Entra principal, which is a member of internal_api. It sets no statement
// timeout for the whole connection: the scheduled publication sweep sets its own for each
// transaction.
export const db = createDb(config.db, { applicationName: 'fphd-internal-worker' });
