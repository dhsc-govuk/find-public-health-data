import {
  createContext,
  type MiddlewareFunction,
  type RouterContext,
  RouterContextProvider,
  redirect,
} from 'react-router';

import type { WebSessionUser } from './oidc-auth.ts';
import { pagePath } from './page-url.ts';

type SessionContextReader = {
  get<T>(context: RouterContext<T>): T;
};

const requestSessionContext = createContext<WebSessionUser | undefined>();

/** Sends a visitor without a session to sign in, and one `allows` refuses to `forbiddenPath`. */
export function createRequireSessionMiddleware({
  allows,
  forbiddenPath,
  signInPath,
}: {
  allows: (session: WebSessionUser) => boolean;
  forbiddenPath: string;
  signInPath: string;
}): MiddlewareFunction<Response> {
  return async ({ context, request }, next) => {
    const session = getSession(context);

    if (session === undefined) {
      const requestUrl = new URL(request.url);
      const signInUrl = new URL(signInPath, requestUrl);
      signInUrl.searchParams.set('returnTo', pagePath(requestUrl));
      throw redirect(`${signInUrl.pathname}${signInUrl.search}`);
    }

    if (!allows(session)) throw redirect(forbiddenPath);

    return next();
  };
}

/** The signed-in person, as the Express host found them for this request. */
export function getSession(context: SessionContextReader): WebSessionUser | undefined {
  return context.get(requestSessionContext);
}

/** A loader's context holding the signed-in person, or nobody. */
export function createSessionContext(user: WebSessionUser | undefined): RouterContextProvider {
  const context = new RouterContextProvider();
  context.set(requestSessionContext, user);
  return context;
}
