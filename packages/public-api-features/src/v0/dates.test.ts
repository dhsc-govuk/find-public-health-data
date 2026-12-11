import { describe, expect, it } from 'vitest';

import { endOf, isPartialDate, startOf, startsAfter } from './dates.ts';

describe('isPartialDate', () => {
  it.each(['2024', '2024-02', '2024-02-29'])('takes %s', (value) => {
    expect(isPartialDate(value)).toBe(true);
  });

  it.each(['0000', '2024-13', '2023-02-29', '2024-04-31', '24', '2024-1'])(
    'refuses %s',
    (value) => {
      expect(isPartialDate(value)).toBe(false);
    },
  );
});

describe('startOf', () => {
  it.each([
    ['2021', '2021-01-01'],
    ['2021-04', '2021-04-01'],
    ['2021-04-15', '2021-04-15'],
  ])('takes %s as %s', (partial, date) => {
    expect(startOf(partial)).toBe(date);
  });
});

describe('endOf', () => {
  it.each([
    ['2022', '2022-12-31'],
    ['2024-02', '2024-02-29'],
    ['2023-02', '2023-02-28'],
    ['2022-03-15', '2022-03-15'],
  ])('takes %s as ending %s', (partial, date) => {
    expect(endOf(partial)).toBe(date);
  });
});

describe('startsAfter', () => {
  it.each([
    ['2023', '2022', true],
    ['2022-04', '2022-03-31', true],
    ['2022', '2022', false],
    ['2022-12-31', '2022', false],
  ])('takes a range from %s to %s as starting after it ends: %s', (from, to, after) => {
    expect(startsAfter(from, to)).toBe(after);
  });
});
