import { describe, expect, it } from 'vitest';

import { isLonger } from './durations.ts';

describe('isLonger', () => {
  it.each([
    ['P1Y', 'P6W'],
    ['P1Y', 'P11M'],
    ['P12M', 'P364D'],
    ['P2M', 'P8W'],
    ['P70Y', 'P50Y'],
  ])('takes %s as longer than %s', (longer, shorter) => {
    expect(isLonger(longer, shorter)).toBe(true);
  });

  it.each([
    ['P1M', 'P30D'],
    ['P30D', 'P1M'],
    ['P1Y', 'P12M'],
    ['P1Y', 'P365D'],
    ['P4W', 'P1M'],
  ])('does not take %s as longer than %s', (longer, shorter) => {
    expect(isLonger(longer, shorter)).toBe(false);
  });
});
