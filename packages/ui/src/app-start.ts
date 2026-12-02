/** The global the client entry sets when it runs, so the inline start script knows it has. */
const STARTED_FLAG = 'fphdAppStarted';

/**
 * The inline script at the top of the body. A browser that can run the app gets the
 * govuk-frontend-supported class before first paint, so enhanced components don't flash their
 * no-JavaScript layout. If the app then fails to start, the script takes the class away again and
 * the page falls back to its no-JavaScript layout, where every control can be reached and
 * submitted. It falls back when a script or module preload fails to load, or when an error is
 * thrown or a promise rejected before the app has started. React Router imports route modules in
 * an inline module script, whose failed import fires an error event at it, and the entry with a
 * dynamic import, which rejects.
 *
 * A slow app is not a failed one, so there is no time limit: the page would open its filters and
 * snap them shut again whenever the app took a while to arrive. A request that hangs without ever
 * failing therefore leaves the page as it is until the browser gives up on it.
 */
export const APP_START_SCRIPT = `(function () {
  if (!('noModule' in HTMLScriptElement.prototype)) return;
  var body = document.body;
  body.classList.add('govuk-frontend-supported');
  function fallBack() {
    if (!window.${STARTED_FLAG}) body.classList.remove('govuk-frontend-supported');
  }
  addEventListener('error', function (event) {
    var target = event.target;
    if (
      event instanceof ErrorEvent ||
      target instanceof HTMLScriptElement ||
      (target instanceof HTMLLinkElement && target.rel === 'modulepreload')
    ) {
      fallBack();
    }
  }, true);
  addEventListener('unhandledrejection', fallBack);
})();`;

/**
 * Tells the inline start script that the app has started, so it no longer falls back. If the
 * script fell back already, after an error the app recovered from, the class goes back on.
 */
export function markAppStarted() {
  (window as Window & { [STARTED_FLAG]?: boolean })[STARTED_FLAG] = true;
  document.body.classList.add('govuk-frontend-supported');
}
