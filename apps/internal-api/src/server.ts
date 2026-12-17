import {
  checkDependencies,
  createBearerAuthenticator,
  discoverSigningKeys,
  serverLogging,
  startServer,
} from '@fphd/api-server';
import { closeDb, createRepositories, pingDb } from '@fphd/db';
import { createInternalRepositories } from '@fphd/internal-api-features';
import { createAzureBlobStorage } from '@fphd/internal-storage';
import { createLogger } from '@fphd/logger';

import { createApp } from './app.ts';
import * as config from './config.ts';
import { db } from './db.ts';

const logger = createLogger({
  name: 'internal-api',
  level: config.log.level,
  pretty: config.log.pretty,
  requestDetails: config.log.requestDetails,
});

const storage = await createAzureBlobStorage(config.storage);
const internalRepositories = createInternalRepositories(db);
const { issuer, audience, teamParentGroups } = config.identity;
const parentGroupIds = Object.keys(teamParentGroups);

const authenticator = createBearerAuthenticator({
  issuer,
  audience,
  keys: await discoverSigningKeys(issuer),
  resolve: async ({ oid, roles, groupIds }) => {
    const context = await internalRepositories.users.findContext(
      issuer,
      oid,
      groupIds,
      parentGroupIds,
    );
    return context === undefined
      ? undefined
      : { roles, sub: context.userId, teams: context.teamIds };
  },
  // The role names live in the infra repo's identity/ too, so a role the code doesn't know means
  // the two have drifted apart.
  onUnknownRole: (role) => logger.warn({ role }, 'A token carried a role the API does not know'),
});

const server = startServer({
  app: createApp({
    logger,
    repositories: createRepositories(db),
    internalRepositories,
    session: authenticator,
    signIns: { issuer, teamParentGroups },
    storage,
    compress: config.compress,
    revisionHeader: config.revisionHeader,
  }),
  host: config.host,
  port: config.port,
  shutdown: config.shutdown,
  ...serverLogging(logger, {
    port: config.port,
    revision: config.revision,
    onShutdown: () => closeDb(db),
  }),
});

server.once('listening', () => {
  void checkDependencies(logger, [
    { name: 'database', check: () => pingDb(db) },
    { name: 'blob storage', check: () => storage.ping() },
  ]);
});
