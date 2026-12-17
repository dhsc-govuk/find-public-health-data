import { normalizeReturnTo } from '@fphd/auth';
import { getSession } from '@fphd/web-server/session';
import { type LoaderFunctionArgs, redirect } from 'react-router';

import { DASHBOARD_PATH } from '../dashboard/paths.ts';

// Every route that needs a session sends a signed-out visitor here, with the page they wanted
// carried through to the sign-in itself.
export function loadSignInLanding({ context, request }: LoaderFunctionArgs) {
  if (getSession(context) !== undefined) return redirect(DASHBOARD_PATH);

  const returnTo = normalizeReturnTo(new URL(request.url).searchParams.get('returnTo'));
  const query = returnTo === '/' ? '' : `?${new URLSearchParams({ returnTo })}`;

  return { signInHref: `/sign-in${query}` };
}
