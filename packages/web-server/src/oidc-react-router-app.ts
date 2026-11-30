import type { Request } from 'express';
import type { RouterContextProvider } from 'react-router';

import { createOidcAuth, type OidcAuthOptions } from './oidc-auth.ts';
import { createPagePathCheck } from './page-paths.ts';
import { createReactRouterApp, type ReactRouterBuildLoader } from './react-router-app.ts';

interface OidcReactRouterAppOptions {
  auth: Omit<OidcAuthOptions, 'isPagePath'>;
  trustedProxyHops: number;
  extendContext?: (context: RouterContextProvider, request: Request, signal: AbortSignal) => void;
}

/** A React Router app that people sign in to with OpenID Connect, at the Express host. */
export async function createOidcReactRouterApp(
  loadBuild: ReactRouterBuildLoader,
  { auth, trustedProxyHops, extendContext }: OidcReactRouterAppOptions,
) {
  const authRouter = await createOidcAuth({
    ...auth,
    // Per call rather than once: in development the build is reloaded as routes change.
    isPagePath: async (path) => createPagePathCheck(await loadBuild())(path),
  });

  return createReactRouterApp(loadBuild, {
    backendMiddleware: [authRouter],
    signsIn: true,
    trustedProxyHops,
    // Spread rather than passed directly: exactOptionalPropertyTypes rejects an explicit undefined.
    ...(extendContext === undefined ? {} : { extendContext }),
  });
}
