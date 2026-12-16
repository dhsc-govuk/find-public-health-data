import { AppShell, backLinkFrom, RootErrorBoundary } from '@fphd/ui';
import { useEffect } from 'react';
import { href, Outlet, useMatches, useRouteLoaderData } from 'react-router';

import type { loader } from './root.tsx';

const signedOut = { canEditIndicators: false, canManage: false, signedIn: false };

function navigationFor({
  canEditIndicators,
  canManage,
  signedIn,
}: {
  canEditIndicators: boolean;
  canManage: boolean;
  signedIn: boolean;
}) {
  return [
    ...(canManage ? [{ href: href('/manage/topics'), text: 'Topics' }] : []),
    ...(canEditIndicators ? [{ href: href('/publish/guidance'), text: 'Guidance' }] : []),
    { href: href('/sign-in'), text: signedIn ? 'Account' : 'Sign in' },
  ];
}

/**
 * Reloads a page the browser restores from its back-forward cache when the user goes back or
 * forward. A restored page shows what it showed when the user left it, so a form could still
 * hold answers or hidden values the user has since replaced. Reloading asks the server again.
 *
 * The page is fetched again with a GET rather than reloaded. A page that was the response to a
 * form post, such as the data table upload showing its errors, would otherwise be posted again,
 * and the browser would ask the user to confirm sending the form a second time.
 */
function useReloadWhenRestored() {
  useEffect(() => {
    const reload = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.replace(window.location.href);
    };
    window.addEventListener('pageshow', reload);
    return () => window.removeEventListener('pageshow', reload);
  }, []);
}

/**
 * The layout around every page, below the root. Its error boundary catches every error except one
 * from the root's own loader, so an error page replaces only the page body and the document keeps
 * its stylesheets. See RootErrorBoundary.
 */
export default function InternalShell() {
  const data = useRouteLoaderData<typeof loader>('root');
  const backLink = backLinkFrom(useMatches());
  useReloadWhenRestored();

  return (
    <AppShell
      audience="Internal"
      environmentName={data?.environmentName}
      feedbackMailbox={data?.feedbackMailbox}
      backHref={backLink?.href}
      backText={backLink?.text}
      navigation={navigationFor(data ?? signedOut)}
      serviceHref={href('/dashboard')}
    >
      <Outlet />
    </AppShell>
  );
}

/** The error page, for this layout and for the root. */
export function ErrorBoundary() {
  // The root loader may not have run, or may be what failed. When it ran, the navigation follows
  // the person's session, as on any other page. Otherwise it's the signed-out navigation, rather
  // than a guess, and the environment banner and feedback address are left out too.
  const data = useRouteLoaderData<typeof loader>('root');

  return (
    <RootErrorBoundary
      audience="Internal"
      environmentName={data?.environmentName}
      feedbackMailbox={data?.feedbackMailbox}
      navigation={navigationFor(data ?? signedOut)}
      serviceHref={href('/dashboard')}
    />
  );
}
