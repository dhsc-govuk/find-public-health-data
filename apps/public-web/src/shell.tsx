import { AppShell, RootErrorBoundary } from '@fphd/ui';
import { href, Outlet, useRouteLoaderData } from 'react-router';

import type { loader } from './root.tsx';

const navigation = [
  { href: href('/'), text: 'Home' },
  { href: href('/search'), text: 'Search' },
  { href: href('/topics'), text: 'Topics' },
  { href: href('/frameworks-and-programmes'), text: 'Frameworks and programmes' },
  { href: href('/contact'), text: 'Contact us' },
];

/**
 * The environment name and feedback mailbox from the root loader. The error page renders without
 * them if the root loader failed.
 */
function useShellSettings() {
  const data = useRouteLoaderData<typeof loader>('root');
  return { environmentName: data?.environmentName, feedbackMailbox: data?.feedbackMailbox };
}

/**
 * The layout around every page, below the root. Its error boundary catches every error except one
 * from the root's own loader, so an error page replaces only the page body and the document keeps
 * its stylesheets. See RootErrorBoundary.
 */
export default function PublicShell() {
  return (
    <AppShell audience="Public" navigation={navigation} {...useShellSettings()}>
      <Outlet />
    </AppShell>
  );
}

/** The error page, for this layout and for the root. */
export function ErrorBoundary() {
  return <RootErrorBoundary audience="Public" navigation={navigation} {...useShellSettings()} />;
}
