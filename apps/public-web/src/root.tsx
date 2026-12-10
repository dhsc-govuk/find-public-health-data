import '@fphd/ui/styles.scss';

import { AppDocument, rootMeta } from '@fphd/ui';
import { environmentContext } from '@fphd/web-server/environment-context';
import { feedbackMailboxContext } from '@fphd/web-server/feedback-mailbox-context';
import { Outlet } from 'react-router';

import type { Route } from './+types/root';

export const Layout = AppDocument;
export const meta = rootMeta;

export function loader({ context }: Route.LoaderArgs) {
  return {
    environmentName: context.get(environmentContext),
    feedbackMailbox: context.get(feedbackMailboxContext),
  };
}

/**
 * The environment name and feedback mailbox stay the same for as long as the server runs, so the
 * root loader runs
 * once per page load. Without this, every client-side navigation, such as switching a tab, would
 * also request the root's data from the server.
 */
export function shouldRevalidate() {
  return false;
}

/**
 * The root renders only its child routes. The page layout, and the error page for every error
 * below the root, live in shell.tsx. React Router wraps the root's component in `Layout`, so the
 * root needs one even though the shell does the work.
 */
export default function PublicApp() {
  return <Outlet />;
}

// The root's error boundary shows the same error page as the shell's, for a failure of the root
// loader itself.
export { ErrorBoundary } from './shell.tsx';
