import '@fphd/ui/styles.scss';

import { canEditIndicators, canManage } from '@fphd/auth/permissions';
import { AppDocument, rootMeta } from '@fphd/ui';
import { environmentContext } from '@fphd/web-server/environment-context';
import { feedbackMailboxContext } from '@fphd/web-server/feedback-mailbox-context';
import { flashMiddleware } from '@fphd/web-server/flash';
import { getSession } from '@fphd/web-server/session';
import { Outlet } from 'react-router';

import type { Route } from './+types/root';

export const Layout = AppDocument;
export const meta = rootMeta;
export const middleware: Route.MiddlewareFunction[] = [flashMiddleware];

export function loader({ context }: Route.LoaderArgs) {
  const session = getSession(context);

  return {
    canEditIndicators: session !== undefined && canEditIndicators(session),
    canManage: session !== undefined && canManage(session),
    environmentName: context.get(environmentContext),
    feedbackMailbox: context.get(feedbackMailboxContext),
    signedIn: session !== undefined,
  };
}

/**
 * The root renders only its child routes. The page layout, and the error page for every error
 * below the root, live in shell.tsx. React Router wraps the root's component in `Layout`, so the
 * root needs one even though the shell does the work.
 */
export default function InternalApp() {
  return <Outlet />;
}

// The root's error boundary shows the same error page as the shell's, for a failure of the root
// loader or middleware itself.
export { ErrorBoundary } from './shell.tsx';
