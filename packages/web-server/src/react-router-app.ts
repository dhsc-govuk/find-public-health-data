import { createRequestHandler } from '@react-router/express';
import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import { RouterContextProvider, type ServerBuild } from 'react-router';

import { loggerContext } from './logger-context.ts';
import { nonceContext } from './nonce-context.ts';
import { webSessionOf } from './oidc-auth.ts';
import { createSessionContext } from './session.ts';

/** The keys ServerBuild marks optional, worked out from the type so a new one needs no edit here. */
type OptionalServerBuildKey = {
  [K in keyof ServerBuild]-?: object extends Pick<ServerBuild, K> ? K : never;
}[keyof ServerBuild];

type GeneratedServerBuild = Omit<ServerBuild, OptionalServerBuildKey> & {
  [K in OptionalServerBuildKey]?: ServerBuild[K] | undefined;
};

export type ReactRouterBuildLoader = () => Promise<GeneratedServerBuild>;

/**
 * React Router's generated module emits optional build fields as required
 * properties whose values can be undefined. Convert that generated shape into
 * the public ServerBuild shape by omitting absent optional fields. Required
 * fields always have a value, so only optional ones are dropped.
 */
function normalizeServerBuild(build: GeneratedServerBuild): ServerBuild {
  return Object.fromEntries(
    Object.entries(build).filter(([, value]) => value !== undefined),
  ) as unknown as ServerBuild;
}

interface ReactRouterAppOptions {
  backendMiddleware?: readonly RequestHandler[];
  /** Whether people sign in to the app, so that loaders see who is signed in. */
  signsIn?: boolean;
  /** Proxies in front of the app whose X-Forwarded-* headers are trusted; 0 trusts none. */
  trustedProxyHops: number;
  /**
   * Runs after the nonce and logger are set, so it can add further values to the loader/action
   * context. The request lets a value be request-scoped, such as the API client. The signal
   * aborts as the loader's `request.signal` does, when the browser leaves before the response
   * finishes.
   */
  extendContext?: (context: RouterContextProvider, request: Request, signal: AbortSignal) => void;
}

/** The signal `@react-router/express` gives the loader's request, built the same way. */
function abortedOnClose(response: Response): AbortSignal {
  const controller = new AbortController();
  let finished = false;
  response.on('finish', () => {
    finished = true;
  });
  response.on('close', () => {
    if (!finished) controller.abort();
  });
  return controller.signal;
}

export function createReactRouterApp(
  loadBuild: ReactRouterBuildLoader,
  {
    backendMiddleware = [],
    signsIn = false,
    trustedProxyHops,
    extendContext,
  }: ReactRouterAppOptions,
): Express {
  const app = express();

  app.disable('x-powered-by');
  // Host, protocol and client address from X-Forwarded-* once a proxy sits in front, or React
  // Router's action origin check compares the browser's Origin against the ingress host.
  app.set('trust proxy', trustedProxyHops);
  app.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  for (const middleware of backendMiddleware) app.use(middleware);

  app.use(
    createRequestHandler({
      build: async () => normalizeServerBuild(await loadBuild()),
      getLoadContext: (request, response) => {
        const context = signsIn
          ? createSessionContext(webSessionOf(response))
          : new RouterContextProvider();
        context.set(nonceContext, response.locals.nonce);
        context.set(loggerContext, response.locals.logger);
        extendContext?.(context, request, abortedOnClose(response));
        return context;
      },
    }),
  );

  return app;
}
