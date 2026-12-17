import { describe, expect, it } from 'vitest';

import { collectRoutes } from './routes.ts';

const routeTable = JSON.stringify([
  {
    id: 'root',
    path: '',
    file: 'root.tsx',
    children: [
      { id: 'home', index: true, file: './home.tsx' },
      { id: 'sign-in', path: 'sign-in', file: './sign-in.tsx' },
      {
        id: 'authenticated',
        file: './authenticated.tsx',
        children: [
          { id: 'topic', path: 'topics/:slug', file: '../topic/route.tsx' },
          {
            id: 'publisher',
            file: './publisher.tsx',
            children: [{ id: 'manage', path: 'manage', file: './manage.tsx' }],
          },
        ],
      },
      { id: 'catch-all', path: '*', file: '../not-found-route.tsx' },
    ],
  },
]);

describe('collectRoutes', () => {
  it('collects every matchable route with its module, pathless layouts contributing nothing', () => {
    expect(collectRoutes(routeTable)).toEqual([
      { path: '/', file: './home.tsx' },
      { path: '/sign-in', file: './sign-in.tsx' },
      { path: '/topics/:slug', file: '../topic/route.tsx' },
      { path: '/manage', file: './manage.tsx' },
      { path: '/*', file: '../not-found-route.tsx' },
    ]);
  });

  it('prefixes a child with its pathful parent', () => {
    const nested = JSON.stringify([
      { path: 'manage', file: 'manage.tsx', children: [{ path: 'topics', file: 'topics.tsx' }] },
    ]);

    expect(collectRoutes(nested).map((route) => route.path)).toEqual(['/manage', '/manage/topics']);
  });

  it('resolves an index route to its parent path', () => {
    const nested = JSON.stringify([
      { path: 'manage', file: 'manage.tsx', children: [{ index: true, file: 'index.tsx' }] },
    ]);

    expect(collectRoutes(nested).map((route) => route.path)).toEqual(['/manage', '/manage']);
  });

  it('treats an empty path as a layout', () => {
    expect(collectRoutes(JSON.stringify([{ path: '', file: 'root.tsx' }]))).toEqual([]);
  });

  it('keeps a bare slash as the root route', () => {
    expect(collectRoutes(JSON.stringify([{ path: '/', file: 'home.tsx' }]))).toEqual([
      { path: '/', file: 'home.tsx' },
    ]);
  });

  it('normalises stray slashes in a segment', () => {
    expect(collectRoutes(JSON.stringify([{ path: '/topics/', file: 'a.tsx' }]))).toEqual([
      { path: '/topics', file: 'a.tsx' },
    ]);
  });

  it('rejects a matchable route with no module', () => {
    expect(() => collectRoutes('[{"path":"a"}]')).toThrow(/matchable route with no module/);
  });
});
