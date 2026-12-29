import { parseRouteTable, type RouteNode } from './route-table.ts';

/**
 * Every route module path in `react-router routes --json` output, including nested routes. The
 * paths are as written in `routes.ts`, so they are relative to the app's `appDirectory`.
 */
export function collectRouteFiles(json: string): string[] {
  return collectFiles(parseRouteTable(json));
}

function collectFiles(nodes: RouteNode[]): string[] {
  return nodes.flatMap((node) => [
    ...(node.file === undefined ? [] : [node.file]),
    ...collectFiles(node.children),
  ]);
}
