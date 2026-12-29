import { loadWebServerConfig } from '@fphd/config';

export const {
  apiBasicAuth,
  basicAuth,
  betaAccess,
  development,
  environmentName,
  feedbackMailbox,
  host,
  port,
  revision,
  revisionHeader,
  searchPageSize,
  apiUrl,
  trustedProxyHops,
  log,
  shutdown,
} = loadWebServerConfig(process.env, {
  port: 3000,
  apiUrl: 'http://localhost:4000',
});
