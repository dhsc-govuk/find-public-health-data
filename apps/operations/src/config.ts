import { loadConfig } from './load-config.ts';

// Parses the real environment once, at import — a misconfigured job fails here, before any
// command touches the database. Import as `import * as config from './config.ts'`.
/** @public The CLI hands this whole module to each command, which knip doesn't follow. */
export const { appEnv, log, db, roles, publishedSnapshot, dataMigration, oidcIssuer } = loadConfig(
  process.env,
);
