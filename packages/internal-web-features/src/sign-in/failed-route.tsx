import { createDocumentMeta } from '@fphd/ui';

import { SignInFailedPage } from './failed-page.tsx';

export const meta = createDocumentMeta('Sign-in did not complete');

export function SignInFailedRoute() {
  return <SignInFailedPage />;
}

export default SignInFailedRoute;
