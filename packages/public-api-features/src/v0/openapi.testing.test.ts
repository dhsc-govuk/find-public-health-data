import { describe, expect, it } from 'vitest';

import { expectToMatchSpec } from './openapi.testing.ts';

const area = {
  code: 'E06000047',
  name: 'County Durham',
  type: 'counties-and-unitary-authorities',
  valid_from: '2009-04-01',
  valid_to: null,
  parents: [],
};

describe('expectToMatchSpec', () => {
  it('accepts a body with only the properties the spec declares', () => {
    expect(() => expectToMatchSpec('/v0/areas', 200, { data: [area] })).not.toThrow();
  });

  it('refuses a property the spec leaves out, also within an allOf', () => {
    expect(() => expectToMatchSpec('/v0/areas', 200, { data: [area], next: null })).toThrow(
      /unevaluated properties/,
    );
    expect(() =>
      expectToMatchSpec('/v0/areas', 200, { data: [{ ...area, is_current: true }] }),
    ).toThrow(/unevaluated properties/);
  });
});
