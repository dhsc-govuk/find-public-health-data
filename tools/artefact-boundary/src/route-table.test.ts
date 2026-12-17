import { describe, expect, it } from 'vitest';

import { parseRouteTable } from './route-table.ts';

describe('parseRouteTable', () => {
  it('reads each route with its children, defaulting a missing index flag and children', () => {
    const table = JSON.stringify([
      {
        id: 'root',
        path: '',
        file: 'root.tsx',
        children: [
          { id: 'home', index: true, file: './home.tsx' },
          { id: 'layout', children: [{ id: 'manage', path: 'manage', file: './manage.tsx' }] },
        ],
      },
    ]);

    expect(parseRouteTable(table)).toEqual([
      {
        path: '',
        index: false,
        file: 'root.tsx',
        children: [
          { path: undefined, index: true, file: './home.tsx', children: [] },
          {
            path: undefined,
            index: false,
            file: undefined,
            children: [{ path: 'manage', index: false, file: './manage.tsx', children: [] }],
          },
        ],
      },
    ]);
  });

  it('reports the output it could not parse', () => {
    expect(() => parseRouteTable('not json')).toThrow(/Could not parse the route table/);
  });

  // A route the parser did not recognise is a route the checks never look at, so an unexpected
  // shape has to be reported rather than skipped.
  it('rejects a route table that is not an array', () => {
    expect(() => parseRouteTable('{"routes":[]}')).toThrow(/not an array of routes/);
  });

  it.each(['["root.tsx"]', '[[]]'])('rejects a route that is not an object: %s', (json) => {
    expect(() => parseRouteTable(json)).toThrow(/not an object/);
  });

  it('rejects a route whose path is not a string', () => {
    expect(() => parseRouteTable('[{"path":42}]')).toThrow(/path is not a string/);
  });

  it('rejects a route whose index flag is not a boolean', () => {
    expect(() => parseRouteTable('[{"index":"yes"}]')).toThrow(/index flag is not a boolean/);
  });

  it('rejects a route whose file is not a string', () => {
    expect(() => parseRouteTable('[{"file":42}]')).toThrow(/file is not a string/);
  });

  it('rejects an unexpected shape nested in children', () => {
    expect(() => parseRouteTable('[{"file":"a.tsx","children":{}}]')).toThrow(
      /not an array of routes/,
    );
  });
});
