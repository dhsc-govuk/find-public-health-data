/** One route in `react-router routes --json` output, as far as the checks in this repo read it. */
export type RouteNode = {
  path: string | undefined;
  index: boolean;
  file: string | undefined;
  children: RouteNode[];
};

/**
 * The routes in `react-router routes --json` output, nested as the table nests them. Module paths
 * are as written in `routes.ts`, relative to the app directory.
 */
export function parseRouteTable(json: string): RouteNode[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (cause) {
    throw new Error(`Could not parse the route table as JSON:\n${json}`, { cause });
  }
  return asRouteNodes(parsed, json);
}

/**
 * The route table comes from another tool, so its shape is checked here, once, rather than
 * re-narrowed at every level of the walk. A shape this does not recognise is reported rather than
 * skipped: a route quietly dropped here is a route the checks never look at.
 */
function asRouteNodes(value: unknown, json: string): RouteNode[] {
  if (!Array.isArray(value)) {
    throw new Error(`The route table is not an array of routes:\n${json}`);
  }

  return value.map((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`The route table holds a route that is not an object:\n${json}`);
    }

    const { path, index, file, children } = entry as {
      path?: unknown;
      index?: unknown;
      file?: unknown;
      children?: unknown;
    };
    if (path !== undefined && typeof path !== 'string') {
      throw new Error(`The route table holds a route whose path is not a string:\n${json}`);
    }
    if (index !== undefined && typeof index !== 'boolean') {
      throw new Error(`The route table holds a route whose index flag is not a boolean:\n${json}`);
    }
    if (file !== undefined && typeof file !== 'string') {
      throw new Error(`The route table holds a route whose file is not a string:\n${json}`);
    }

    return {
      path,
      index: index === true,
      file,
      children: children === undefined ? [] : asRouteNodes(children, json),
    };
  });
}
