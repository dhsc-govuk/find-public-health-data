import { createLogger } from '@fphd/logger';
import { serverLogging, startReactRouterServer } from '@fphd/web-server';

import * as config from './server/config.ts';

const logger = createLogger({
  name: 'internal-web',
  level: config.log.level,
  pretty: config.log.pretty,
  requestDetails: config.log.requestDetails,
});

await startReactRouterServer({
  basicAuth: config.basicAuth,
  development: config.development,
  // Sign-out redirects to the identity provider's end-session endpoint.
  formActions: [new URL(config.oidc.issuer).origin],
  host: config.host,
  logger,
  port: config.port,
  shutdown: config.shutdown,
  rootDirectory: import.meta.dirname,
  revisionHeader: config.revisionHeader,
  serviceName: 'internal-web',
  ...serverLogging(logger, { port: config.port, revision: config.revision }),
});
