import { type ReactNode, useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * Whether the page has hydrated. It is false on the server and while the server's markup
 * hydrates, then true. A component that first mounts after hydration, such as on a client-side
 * navigation, sees true from its first render, so nothing meant only for the server's markup
 * flashes up.
 */
function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * Content for when the page's JavaScript is not running, such as a submit button for a form
 * whose fields otherwise submit themselves. Unlike `<noscript>`, it is still there when
 * JavaScript is on but the app fails to start. It renders until the page hydrates. While the
 * body has the govuk-frontend-supported class, CSS hides it, so it doesn't flash up as a page
 * loads normally. The inline start script removes that class if the app fails to start, and the
 * content shows (see app-start.ts).
 */
export function UntilHydrated({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  return hydrated ? null : <div className="fphd-until-hydrated">{children}</div>;
}
