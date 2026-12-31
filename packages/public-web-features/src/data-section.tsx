import { type ReactNode, Suspense, useEffect, useState } from 'react';
import { Await, useLocation } from 'react-router';

// Without the fragment, which the server never sees and which would stop the link reloading the page.
const retryUrl = ({ pathname, search }: { pathname: string; search: string }) =>
  `${pathname}${search}`;

export function SectionError({ label, href }: { label: string; href?: string | undefined }) {
  const location = useLocation();
  const url = href ?? retryUrl(location);
  return (
    <p className="govuk-body" role="alert">
      {label} could not be loaded.{' '}
      <a className="govuk-link" href={url}>
        Try again
      </a>
      .
    </p>
  );
}

export function DataSection<T>({
  label,
  resolve,
  children,
}: {
  label: string;
  resolve: T | Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const location = useLocation();
  const url = retryUrl(location);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  // Keep the same tree when document values become deferred navigation data, preserving controls.
  return (
    <Suspense
      key={location.pathname}
      fallback={
        <p className="govuk-body" role="status">
          Loading {label}…
          {/* An aborted server render must still offer recovery without JavaScript. */}
          {!hydrated && (
            <>
              {' '}
              <a className="govuk-link" href={url}>
                Try again
              </a>
              .
            </>
          )}
        </p>
      }
    >
      <Await resolve={resolve} errorElement={<SectionError label={label} />}>
        {children}
      </Await>
    </Suspense>
  );
}

export function useDataReady(values: unknown[]) {
  const [settled, setSettled] = useState<unknown[]>([]);
  const ready = values.every(
    (value, index) => !(value instanceof Promise) || settled[index] === value,
  );
  useEffect(() => {
    if (ready) return;
    let active = true;
    void Promise.allSettled(values).then(() => {
      if (active) setSettled(values);
    });
    return () => {
      active = false;
    };
  }, [values, ready]);
  return ready;
}
