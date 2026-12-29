import { createDocumentMeta } from '@fphd/ui';
import { useLoaderData } from 'react-router';

import { loadSignInLanding } from './loader.ts';
import { SignInLandingPage } from './page.tsx';

export const loader = loadSignInLanding;

export const meta = createDocumentMeta('Sign in to manage indicators');

export function SignInLandingRoute() {
  const { signInHref } = useLoaderData<typeof loader>();

  return <SignInLandingPage signInHref={signInHref} />;
}

export default SignInLandingRoute;
