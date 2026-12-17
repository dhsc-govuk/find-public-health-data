import { parseRouteTable, type RouteNode } from '@fphd/artefact-boundary/route-table';

/** A URL pattern a request can match, with the module that answers it. */
export type Route = {
  path: string;
  file: string;
};

/**
 * Every matchable route in `react-router routes --json` output: pathful routes and index routes,
 * at any depth, with their parents' paths prefixed. A pathless layout contributes nothing of its
 * own but its children are still walked. Module paths are as written in `routes.ts`, relative to
 * the app directory.
 */
export function collectRoutes(json: string): Route[] {
  return collect(parseRouteTable(json), '', json);
}

// A root `path: ""` is a layout in all but name: it matches nothing by itself. A bare `/` does.
function collect(nodes: RouteNode[], parent: string, json: string): Route[] {
  return nodes.flatMap((node) => {
    const segment = (node.path ?? '').replace(/^\/+|\/+$/g, '');
    const own = segment === '' ? parent : `${parent}/${segment}`;
    const matches = node.index || (node.path !== undefined && node.path !== '');
    if (matches && node.file === undefined) {
      throw new Error(`The route table holds a matchable route with no module:\n${json}`);
    }
    return [
      ...(matches && node.file !== undefined ? [{ path: own || '/', file: node.file }] : []),
      ...collect(node.children, own, json),
    ];
  });
}
