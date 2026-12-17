import path from 'node:path';

import type { RouteConfigEntry } from '@react-router/dev/routes';
import { describe, expect, it } from 'vitest';

import routes from './routes.ts';

function routeIds(entries: RouteConfigEntry[]): Array<string | undefined> {
  return entries.flatMap((entry) => [entry.id, ...routeIds(entry.children ?? [])]);
}

function routeFiles(entries: RouteConfigEntry[]): string[] {
  return entries.flatMap((entry) => [entry.file, ...routeFiles(entry.children ?? [])]);
}

// React Router resolves a route's file against the app directory, which is this test's own.
const appDirectory = import.meta.dirname;

/**
 * The route modules that sit in the app itself, as paths from the app directory, however the
 * route table spells them: `./home.tsx`, `home.tsx`, `pages/home.tsx` or an absolute path.
 */
function appRouteFiles(entries: RouteConfigEntry[]): string[] {
  const inApp = routeFiles(entries)
    .map((file) => path.relative(appDirectory, path.resolve(appDirectory, file)))
    .filter((file) => file !== '..' && !file.startsWith(`..${path.sep}`) && !path.isAbsolute(file));
  return [...new Set(inApp)].sort();
}

describe('routes', () => {
  // A data request lists route ids in its _routes query parameter. DAC's App Gateway refuses a
  // query value containing ../, the word src, or 12 or more characters such as -.
  it('gives every route an id the gateway lets through', () => {
    const ids = routeIds(routes);

    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9_]+(?:\/[a-z0-9_]+)*$/);
      expect(id).not.toMatch(/(?:^|\/)src(?:\/|$)/);
    }
  });

  // An error caught at the root remounts the whole document, stylesheets included, so every page
  // must sit under the shell layout, whose error boundary catches it first.
  it('puts every page under the shell layout', () => {
    expect(routes.map((entry) => entry.file)).toEqual(['./shell.tsx']);
  });

  // Pages belong in the features packages. The app keeps only the shell, the layouts that check
  // access, the sign-in route that hands the session reader to its factory, and the indicator
  // preview, which combines both features packages.
  it('keeps only wiring in the app itself', () => {
    expect(appRouteFiles(routes)).toEqual([
      'admin.tsx',
      'authenticated.tsx',
      'dashboard.tsx',
      'indicator-preview-all-data-csv.ts',
      'indicator-preview-compare-areas.ts',
      'indicator-preview-geographies.ts',
      'indicator-preview-metadata.ts',
      'indicator-preview-search.ts',
      'indicator-preview-table-csv.ts',
      'indicator-preview.tsx',
      'publisher.tsx',
      'shell.tsx',
      'sign-in.tsx',
    ]);
  });

  it('counts a route module in the app however its path is written', () => {
    const table: RouteConfigEntry[] = [
      { file: './shell.tsx', children: [{ path: 'reports', file: 'reports.tsx' }] },
      { path: 'pages', file: 'pages/page.tsx' },
      { path: 'up', file: '../src/up.tsx' },
      { path: 'absolute', file: path.join(appDirectory, 'absolute.tsx') },
      { path: 'topics', file: '../../../packages/public-web-features/src/topic/list-route.tsx' },
    ];

    expect(appRouteFiles(table)).toEqual([
      'absolute.tsx',
      path.join('pages', 'page.tsx'),
      'reports.tsx',
      'shell.tsx',
      'up.tsx',
    ]);
  });
});
