import { isRouteErrorResponse, type MetaFunction, useRouteError } from 'react-router';

import { type AppNavigationItem, AppShell } from './app-shell.tsx';
import { NotFoundPage, notFoundHeading, PageIntro } from './content-page.tsx';
import { formatDocumentTitle } from './document-title.tsx';

const problemHeading = 'Sorry, there is a problem with the service';
const blockedHeading = 'Sorry, this request was blocked';

function isNotFound(error: unknown) {
  return isRouteErrorResponse(error) && error.status === 404;
}

/**
 * Whether DAC's App Gateway refused the request. Neither app throws a 403 to its error boundary,
 * so a 403 here is the gateway's. A client-side navigation's data request that it refuses reaches
 * the page as a route error with that status; a page load gets the gateway's own page instead,
 * which the app can't change.
 */
function isBlocked(error: unknown) {
  return isRouteErrorResponse(error) && error.status === 403;
}

/** The heading of the page the root error boundary shows, or undefined when there is no error. */
function errorPageHeading(error: unknown) {
  if (error === null || error === undefined) return undefined;
  if (isNotFound(error)) return notFoundHeading;
  return isBlocked(error) ? blockedHeading : problemHeading;
}

function ErrorPageContent({ error }: { error: unknown }) {
  if (isNotFound(error)) return <NotFoundPage />;
  if (isBlocked(error)) {
    return (
      <PageIntro title={blockedHeading}>
        <p className="govuk-body">
          Our security checks blocked this request. This can happen when a search includes
          characters such as &lt;, &gt; or two hyphens together (--). Remove them and try again.
        </p>
      </PageIntro>
    );
  }
  return (
    <PageIntro title={problemHeading}>
      <p className="govuk-body">Try again later.</p>
    </PageIntro>
  );
}

/**
 * The meta for an app's root route. When the root error boundary renders, React Router passes
 * the route error to this function, and the title names the error page's heading. Otherwise the
 * error is null and the title names only the service.
 */
export const rootMeta: MetaFunction = ({ error }) => [
  { title: formatDocumentTitle(errorPageHeading(error)) },
];

interface RootErrorBoundaryProps {
  audience: 'Public' | 'Internal';
  environmentName?: string | undefined;
  feedbackMailbox?: string | undefined;
  navigation: AppNavigationItem[];
  serviceHref?: string | undefined;
}

/**
 * The error page, inside AppShell because it replaces the layout that normally renders AppShell.
 *
 * Each app renders this from two error boundaries. The shell layout, a pathless route around every
 * page, catches every error below the root. Only an error from the root's own loader or middleware
 * reaches the root's boundary. That boundary still works, but React Router replaces the root's
 * whole element tree when it catches an error, so React remounts the document inside the root's
 * `Layout`: the stylesheet links are inserted afresh, and the page shows unstyled until the
 * browser has loaded them again.
 */
export function RootErrorBoundary({
  audience,
  environmentName,
  feedbackMailbox,
  navigation,
  serviceHref,
}: RootErrorBoundaryProps) {
  const error = useRouteError();

  return (
    <AppShell
      audience={audience}
      environmentName={environmentName}
      feedbackMailbox={feedbackMailbox}
      navigation={navigation}
      serviceHref={serviceHref}
    >
      <ErrorPageContent error={error} />
    </AppShell>
  );
}
