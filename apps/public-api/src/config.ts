import { loadConfig } from './load-config.ts';

// Parses the real environment once, at import — a misconfigured process fails here, at
// startup. Import as `import * as config from './config.ts'`.
export const { basicAuth, host, port, revision, revisionHeader, compress, log, db, shutdown } =
  loadConfig(process.env);
