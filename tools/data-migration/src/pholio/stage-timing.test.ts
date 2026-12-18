import { afterEach, expect, it, vi } from 'vitest';

import { formatElapsed, timedStage } from './stage-timing.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  [0, '0s'],
  [8_400, '8s'],
  [60_000, '1m 00s'],
  [2_472_000, '41m 12s'],
  [3_725_000, '1h 02m 05s'],
])('formats %i milliseconds as %s', (milliseconds, expected) => {
  expect(formatElapsed(milliseconds)).toBe(expected);
});

it('logs how long a stage took and returns its result', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const clock = [1_000, 74_000];
  const result = await timedStage(
    'observations',
    async () => 'written',
    () => clock.shift() ?? 0,
  );
  expect(result).toBe('written');
  expect(log).toHaveBeenCalledExactlyOnceWith('stage observations: 1m 13s');
});

it('logs nothing for a stage that fails', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await expect(
    timedStage('indicators', async () => {
      throw new Error('Cannot translate units: Furlongs');
    }),
  ).rejects.toThrow('Cannot translate units: Furlongs');
  expect(log).not.toHaveBeenCalled();
});
