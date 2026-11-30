import { normalizeReturnTo } from '@fphd/auth';
import { createDocumentMeta } from '@fphd/ui';
import { type LoaderFunctionArgs, type RouterContext, redirect, useLoaderData } from 'react-router';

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

    if (session === undefined) {
      throw redirect(`/auth/sign-in?${new URLSearchParams({ returnTo })}`);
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
