import {
  AzureCliCredential,
  ClientCertificateCredential,
  ClientSecretCredential,
} from '@azure/identity';
import {
  createFakeUsersDirectory,
  createReviewerOidsReader,
  createSignInRecorder,
  devToolsContext,
  reviewerOidsContext,
} from '@fphd/internal-web-features';
import { createLogger } from '@fphd/logger';
import { createApiClient } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { createGraphDirectory, type Directory } from '@fphd/web-server/directory';
import { environmentContext } from '@fphd/web-server/environment-context';
import { feedbackMailboxContext } from '@fphd/web-server/feedback-mailbox-context';
import { createFlashSessionStorage, setFlashStorage } from '@fphd/web-server/flash';
import { loggerContext } from '@fphd/web-server/logger-context';
import { accessTokenOf } from '@fphd/web-server/oidc-auth';
import { createOidcReactRouterApp } from '@fphd/web-server/oidc-react-router';
import { connectRedisSessionStore } from '@fphd/web-server/redis-connection';
import { forwardedRequestIdHeaders } from '@fphd/web-server/request-id-headers';
import { searchPageSizeContext } from '@fphd/web-server/search-page-size-context';
import { createMemorySessionStore } from '@fphd/web-server/session-store';

import * as config from './config.ts';

const flashStorage = createFlashSessionStorage({ audience: 'internal', ...config.webSession });

function createDirectory(): Directory {
  if (config.directory === 'fake') return createFakeUsersDirectory();

  // Deployed, internal-web signs in to Graph as itself, with its certificate. Locally there's no
  // credential, as the local registration is a public client, so it uses the developer's own
  // Azure CLI sign-in.
  const { clientCertificate, clientSecret, clientId, tenantId } = config.oidc;
  const credential =
    tenantId === undefined
      ? new AzureCliCredential()
      : clientCertificate !== undefined
        ? new ClientCertificateCredential(tenantId, clientId, { certificate: clientCertificate })
        : clientSecret !== undefined
          ? new ClientSecretCredential(tenantId, clientId, clientSecret)
          : new AzureCliCredential();

  return createGraphDirectory({
    credential,
    parentGroupIds: Object.keys(config.oidc.teamParentGroups),
  });
}

const directory = createDirectory();
const readReviewerOids = createReviewerOidsReader(directory, config.reviewerGroupIds);

// For what happens outside a request, such as the Redis connection dropping. Always JSON, because
// this module also runs inside Vite in development, where pino-pretty's transport can't load.
const logger = createLogger({
  name: 'internal-web',
  level: config.log.level,
  pretty: false,
  requestDetails: config.log.requestDetails,
});

const sessions =
  config.redis === undefined
    ? { store: createMemorySessionStore(), close: async () => {} }
    : await connectRedisSessionStore({
        ...config.redis,
        onError: (error) => logger.error({ err: error }, 'Redis connection error'),
      });
const { store } = sessions;

/** Closes the Redis connection when the server shuts down. */
export const close = sessions.close;

export const app = await createOidcReactRouterApp(
  () => import('virtual:react-router/server-build'),
  {
    auth: {
      issuer: config.oidc.issuer,
      clientId: config.oidc.clientId,
      clientCertificate: config.oidc.clientCertificate,
      clientSecret: config.oidc.clientSecret,
      apiScopes: config.oidc.apiScopes,
      store,
      cookieName: config.session.cookieName,
      secure: config.session.secure,
      idleSeconds: config.session.idleSeconds,
      maxSeconds: config.session.maxSeconds,
      onTokens: createSignInRecorder({ apiUrl: config.apiUrl, directory }),
      refusedPath: '/access-denied',
      failedPath: '/sign-in-failed',
    },
    trustedProxyHops: config.trustedProxyHops,
    extendContext: (context, request, signal) => {
      const accessToken = request.res === undefined ? undefined : accessTokenOf(request.res);

      // Per request: the signed-in person's access token, which never reaches the browser, and
      // the request id, so the API line and this one read as one flow.
      context.set(
        apiContext,
        createApiClient({
          baseUrl: config.apiUrl,
          uploadTimeoutMs: config.apiUploadTimeoutMs,
          headers: {
            ...(accessToken === undefined ? {} : { authorization: `Bearer ${accessToken}` }),
            ...forwardedRequestIdHeaders(request),
          },
          logger: context.get(loggerContext),
          signal,
        }),
      );
      setFlashStorage(context, flashStorage);
      context.set(devToolsContext, config.offersDevTools);
      context.set(reviewerOidsContext, readReviewerOids);
      context.set(environmentContext, config.environmentName);
      context.set(feedbackMailboxContext, config.feedbackMailbox);
      context.set(searchPageSizeContext, config.searchPageSize);
    },
  },
);
