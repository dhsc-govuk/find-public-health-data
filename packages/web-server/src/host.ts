import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  createBaseApp,
  requestAwareLogger,
  requestLogging,
  type StartServerOptions,
  startServer,
} from '@fphd/express';
import type { Logger } from '@fphd/logger';
import compression from 'compression';
import express, { type Express, type RequestHandler } from 'express';

import { type BasicAuthCredentials, basicAuth } from './basic-auth.ts';
import { securityHeaders } from './security-headers.ts';

export { serverLogging } from '@fphd/express';

interface HostOptions {
  /** Puts everything but the probes behind HTTP basic auth; off when undefined. */
  basicAuth: BasicAuthCredentials | undefined;
  development: boolean;
  /** Origins besides this site's that its forms may lead to, as `securityHeaders` describes. */
  formActions?: readonly string[] | undefined;
  /** The commit to send in every response's `X-Revision` header; none is sent without it. */
  revisionHeader?: string | undefined;
  serviceName: string;
}

function createHost({
  basicAuth: credentials,
  development,
  formActions,
  revisionHeader,
  serviceName,
}: HostOptions) {
  const app = createBaseApp({ serviceName, revisionHeader });

  // After the base, so its JSON probe responses answer without a CSP.
  app.use(securityHeaders({ development, formActions }));
  // After the base too, so Container Apps can probe without credentials.
  if (credentials !== undefined) app.use(basicAuth(credentials));
  // At the host so static assets compress too; Front Door does not compress.
  app.use(compression());

  return app;
}

/** Handed to the React Router app on the response, as the nonce is. Mounted after
 * requestLogging, so loaders and actions log under the request line's id. */
function loggerLocals(logger: Logger): RequestHandler {
  return (request, response, next) => {
    response.locals.logger = requestAwareLogger(logger, request);
    next();
  };
}

interface ProductionHostOptions {
  basicAuth?: BasicAuthCredentials | undefined;
  clientDirectory: string;
  formActions?: readonly string[] | undefined;
  logger: Logger;
  requestHandler: RequestHandler;
  revisionHeader?: string | undefined;
  serviceName: string;
}

export function createProductionHost({
  basicAuth,
  clientDirectory,
  formActions,
  logger,
  requestHandler,
  revisionHeader,
  serviceName,
}: ProductionHostOptions): Express {
  const app = createHost({
    basicAuth,
    development: false,
    formActions,
    revisionHeader,
    serviceName,
  });

  app.use(
    '/assets',
    express.static(join(clientDirectory, 'assets'), { immutable: true, maxAge: '1y' }),
  );
  app.use(express.static(clientDirectory, { index: false, maxAge: '1h' }));
  // After the static handlers, so asset hits stay out of the log.
  app.use(requestLogging(logger));
  app.use(loggerLocals(logger));
  app.use(requestHandler);

  return app;
}

function isRequestHandler(value: unknown): value is RequestHandler {
  return typeof value === 'function';
}

function readRequestHandler(serverModule: unknown): RequestHandler {
  if (
    typeof serverModule !== 'object' ||
    serverModule === null ||
    !('app' in serverModule) ||
    !isRequestHandler(serverModule.app)
  ) {
    throw new Error('React Router server build must export an Express app');
  }

  return serverModule.app;
}

/** The server build's own cleanup, such as closing its Redis connection, if it exports one. */
function readClose(serverModule: unknown): (() => Promise<void>) | undefined {
  if (typeof serverModule !== 'object' || serverModule === null || !('close' in serverModule)) {
    return undefined;
  }
  const { close } = serverModule;
  return typeof close === 'function' ? () => Promise.resolve(close()) : undefined;
}

interface ReactRouterServerOptions extends Omit<StartServerOptions, 'app'> {
  basicAuth?: BasicAuthCredentials | undefined;
  development: boolean;
  formActions?: readonly string[] | undefined;
  logger: Logger;
  rootDirectory: string;
  /** The commit to send in every response's `X-Revision` header; none is sent without it. */
  revisionHeader?: string | undefined;
  /** Names this app in its health responses. */
  serviceName: string;
}

export async function startReactRouterServer({
  basicAuth,
  development,
  formActions,
  logger,
  onShutdown,
  rootDirectory,
  revisionHeader,
  serviceName,
  ...options
}: ReactRouterServerOptions) {
  let app: Express;
  // The handle that would otherwise keep the process alive after the HTTP server has closed,
  // including on every `tsx watch` restart.
  let closeDevServer: (() => Promise<void>) | undefined;
  let closeServerModule: (() => Promise<void>) | undefined;

  if (development) {
    const vite = await import('vite').then(({ createServer }) =>
      createServer({
        appType: 'custom',
        root: rootDirectory,
        server: { middlewareMode: true },
      }),
    );
    closeDevServer = () => vite.close();
    // Vite only watches its root (the app directory), but this app's source lives in the
    // workspace packages outside it — without this, edits there never hot reload. The
    // watcher's own ignore list still excludes node_modules.
    vite.watcher.add(join(rootDirectory, '..', '..', 'packages'));

    app = createHost({ basicAuth, development: true, formActions, revisionHeader, serviceName });
    app.use(vite.middlewares);
    // After Vite's handlers, as production sits after the static ones: page requests only.
    app.use(requestLogging(logger));
    app.use(loggerLocals(logger));
    app.use(async (request, response, next) => {
      try {
        const serverModule: unknown = await vite.ssrLoadModule('./server/app.ts');
        const requestHandler = readRequestHandler(serverModule);
        closeServerModule = readClose(serverModule);
        await requestHandler(request, response, next);
      } catch (error) {
        if (error instanceof Error) vite.ssrFixStacktrace(error);
        next(error);
      }
    });
  } else {
    const clientDirectory = join(rootDirectory, 'dist/client');
    const buildUrl = pathToFileURL(join(rootDirectory, 'dist/server/index.js')).href;
    const serverModule: unknown = await import(buildUrl);
    const requestHandler = readRequestHandler(serverModule);
    closeServerModule = readClose(serverModule);

    app = createProductionHost({
      basicAuth,
      clientDirectory,
      formActions,
      logger,
      requestHandler,
      revisionHeader,
      serviceName,
    });
  }

  return startServer({
    ...options,
    app,
    // `finally`, so a Vite close that rejects does not take the caller's cleanup with it.
    onShutdown: async (signal) => {
      try {
        await closeServerModule?.();
        await closeDevServer?.();
      } finally {
        await onShutdown?.(signal);
      }
    },
  });
}
