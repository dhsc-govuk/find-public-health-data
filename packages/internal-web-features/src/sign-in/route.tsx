import { normalizeReturnTo } from '@fphd/auth';
import { createDocumentMeta } from '@fphd/ui';
import {
  type LoaderFunctionArgs,
  type RouterContext,
  redirectDocument,
  useLoaderData,
} from 'react-router';

import { AccountPage } from './account-page.tsx';

type SessionReader = (context: {
  get<T>(context: RouterContext<T>): T;
}) => { readonly name: string } | undefined;

/**
 * Sends someone who isn't signed in to sign in through Entra, coming back to `returnTo`, and shows
 * someone who is their account.
 */
export function createSignInRoute(readSession: SessionReader) {
  async function loader({ context, request }: LoaderFunctionArgs) {
    const session = readSession(context);
    const returnTo = normalizeReturnTo(new URL(request.url).searchParams.get('returnTo'));

    // A document redirect, because /auth/sign-in is a server route that the browser's router
    // doesn't know, and a client-side navigation to it would show page not found.
    if (session === undefined) {
      throw redirectDocument(`/auth/sign-in?${new URLSearchParams({ returnTo })}`);
    }

    return { name: session.name, returnTo };
  }

  function SignInRoute() {
    const { name, returnTo } = useLoaderData<typeof loader>();

    return <AccountPage name={name} returnTo={returnTo} />;
  }

  return Object.freeze({
    Component: SignInRoute,
    loader,
    meta: createDocumentMeta('Your account'),
  });
}
