import { createDb } from '@fphd/db';

import * as config from './config.ts';

// Connects as the internal_api role. It sets no statement timeout because an upload loads in the
// request: the file streams into one COPY statement for as long as it takes to arrive, and a
// fixed limit would cut a large upload short.
export const db = createDb(config.db, { applicationName: 'fphd-internal-api' });
