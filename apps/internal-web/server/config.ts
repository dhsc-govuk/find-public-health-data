import { loadSignInWebServerConfig } from '@fphd/config';

export const {
  basicAuth,
  development,
  directory,
  environmentName,
  feedbackMailbox,
  host,
  offersDevTools,
  oidc,
  port,
  redis,
  reviewerGroupIds,
  revision,
  revisionHeader,
  searchPageSize,
  apiUrl,
  apiUploadTimeoutMs,
  trustedProxyHops,
  log,
  session,
  webSession,
  shutdown,
} = loadSignInWebServerConfig(process.env, {
  port: 3001,
  apiUrl: 'http://localhost:4001',
});
