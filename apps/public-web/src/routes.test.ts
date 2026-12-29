import type { RouteConfigEntry } from '@react-router/dev/routes';
import { describe, expect, it } from 'vitest';

import routes from './routes.ts';

function routeIds(entries: RouteConfigEntry[]): Array<string | undefined> {
  return entries.flatMap((entry) => [entry.id, ...routeIds(entry.children ?? [])]);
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

  it('keeps framework pages and downloads inside the private beta gate', () => {
    const gate = routes
      .flatMap((entry) => [entry, ...(entry.children ?? [])])
      .find(({ file }) => file === './private-beta-gate.tsx');

    for (const path of [
      'frameworks-and-programmes',
      'frameworks-and-programmes/:slug',
      'frameworks-and-programmes/:slug/table.csv',
    ]) {
      expect(gate?.children?.some((child) => child.path === path)).toBe(true);
    }
  });
});
