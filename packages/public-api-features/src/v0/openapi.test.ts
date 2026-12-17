import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const spec = parse(readFileSync(new URL('../../openapi.yaml', import.meta.url), 'utf8')) as {
  paths: Record<string, { get: { responses: Record<string, unknown> } }>;
};

// The metadata document has one format, so its route never negotiates and never sends 406.
const SINGLE_FORMAT = ['/v0/data/metadata'];

describe('the v0 spec', () => {
  it.each(Object.keys(spec.paths))('declares every problem %s can send', (path) => {
    // Every route refuses unknown parameters, and the error handler answers any route.
    const statuses = ['400', '500', ...(SINGLE_FORMAT.includes(path) ? [] : ['406'])];

    expect(Object.keys(spec.paths[path]?.get.responses ?? {})).toEqual(
      expect.arrayContaining(statuses),
    );
  });
});
