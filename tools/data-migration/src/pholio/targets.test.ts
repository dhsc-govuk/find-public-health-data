import { goalVerdict } from '@fphd/utils/policy-goal';
import { describe, expect, it } from 'vitest';

import { NO_TARGET, type PholioTarget, targetColumns } from './targets.ts';

function target(overrides: Partial<PholioTarget>): PholioTarget {
  return {
    IndicatorID: 90776,
    TargetID: 7,
    FoundTargetID: 7,
    LowerLimit: 2400,
    UpperLimit: 3250,
    BespokeTargetKey: null,
    PolarityId: 1,
    UseCIsForLimitComparison: false,
    ...overrides,
  };
}

/** The verdict the exported goal gives a value, as the public pages judge it. */
function verdict(source: PholioTarget, value: number) {
  const { columns } = targetColumns(source);
  if (columns.goal_lower_comparison === null || columns.goal_lower_value === null)
    throw new Error('no goal');
  if (columns.goal_polarity === null) throw new Error('no polarity');
  return goalVerdict(value, {
    lower: columns.goal_lower_value,
    lowerComparison: columns.goal_lower_comparison,
    upper: columns.goal_upper_value,
    upperComparison: columns.goal_upper_comparison,
    polarity: columns.goal_polarity,
  });
}

describe('targetColumns', () => {
  it('gives an indicator without a target no goal', () => {
    expect(targetColumns(undefined)).toEqual({ columns: NO_TARGET, exclusion: null });
  });

  it('leaves out a target that L_Targets does not hold', () => {
    expect(
      targetColumns(
        target({
          TargetID: 41,
          FoundTargetID: null,
          LowerLimit: null,
          UpperLimit: null,
          PolarityId: null,
          UseCIsForLimitComparison: null,
        }),
      ),
    ).toEqual({
      columns: NO_TARGET,
      exclusion: { indicator_id: 90776, reason: 'target 41 not found' },
    });
  });

  it('maps a two-limit target to a goal with both bands', () => {
    expect(targetColumns(target({}))).toEqual({
      columns: {
        has_goal_benchmark: true,
        goal_lower_comparison: 'less-than',
        goal_lower_value: 2400,
        goal_upper_comparison: 'more-than-or-equal',
        goal_upper_value: 3250,
        goal_polarity: 'higher-is-better',
      },
      exclusion: null,
    });
  });

  // Fingertips' RangeTargetComparer: below the lower limit is one band, at or above the upper
  // limit the other, and anything between is neither.
  it.each([
    { polarity: 1, value: 2399.9, expected: 'bad' },
    { polarity: 1, value: 2400, expected: 'neither' },
    { polarity: 1, value: 3249.9, expected: 'neither' },
    { polarity: 1, value: 3250, expected: 'good' },
    { polarity: 0, value: 2399.9, expected: 'good' },
    { polarity: 0, value: 2400, expected: 'neither' },
    { polarity: 0, value: 3250, expected: 'bad' },
  ])(
    'judges $value as Fingertips does for a two-limit target of polarity $polarity',
    ({ polarity, value, expected }) => {
      expect(verdict(target({ PolarityId: polarity }), value)).toBe(expected);
    },
  );

  // Fingertips' SingleValueTargetComparer: a value at the limit meets it.
  it.each([
    { polarity: 1, value: 74.9, expected: 'bad' },
    { polarity: 1, value: 75, expected: 'good' },
    { polarity: 0, value: 75, expected: 'good' },
    { polarity: 0, value: 75.1, expected: 'bad' },
  ])(
    'judges $value as Fingertips does for a single-limit target of polarity $polarity',
    ({ polarity, value, expected }) => {
      expect(
        verdict(target({ LowerLimit: 75, UpperLimit: null, PolarityId: polarity }), value),
      ).toBe(expected);
    },
  );

  it('maps a single-limit target to a goal with one value', () => {
    expect(
      targetColumns(target({ LowerLimit: 1.161, UpperLimit: null, PolarityId: 0 })).columns,
    ).toEqual({
      has_goal_benchmark: true,
      goal_lower_comparison: 'less-than-or-equal',
      goal_lower_value: 1.161,
      goal_upper_comparison: null,
      goal_upper_value: null,
      goal_polarity: 'lower-is-better',
    });
  });

  it('leaves out a single-limit target that compares confidence intervals', () => {
    expect(
      targetColumns(
        target({
          IndicatorID: 92949,
          LowerLimit: 66.7,
          UpperLimit: null,
          UseCIsForLimitComparison: true,
        }),
      ),
    ).toEqual({
      columns: NO_TARGET,
      exclusion: {
        indicator_id: 92949,
        reason: 'single-limit target compares confidence intervals',
      },
    });
  });

  it('keeps a two-limit target whose flag asks for confidence intervals, which Fingertips ignores', () => {
    expect(targetColumns(target({ UseCIsForLimitComparison: true })).exclusion).toBeNull();
  });

  // Fingertips' RangeTargetComparer with equal limits: below the limit is the lower band, and the
  // limit itself is in the upper band.
  it.each([
    { polarity: 1, value: 79.9, expected: 'bad' },
    { polarity: 1, value: 80, expected: 'good' },
    { polarity: 0, value: 79.9, expected: 'good' },
    { polarity: 0, value: 80, expected: 'bad' },
  ])(
    'judges $value as Fingertips does for equal limits of polarity $polarity',
    ({ polarity, value, expected }) => {
      expect(verdict(target({ LowerLimit: 80, UpperLimit: 80, PolarityId: polarity }), value)).toBe(
        expected,
      );
    },
  );

  it.each([
    {
      overrides: { BespokeTargetKey: 'nth-percentile-range' },
      reason: 'bespoke target nth-percentile-range',
    },
    { overrides: { PolarityId: 99 }, reason: 'target polarity 99 is not RAG' },
    { overrides: { PolarityId: null }, reason: 'target polarity null is not RAG' },
    { overrides: { LowerLimit: null }, reason: 'target has no lower limit' },
    {
      overrides: { UpperLimit: 100 },
      reason: 'target upper limit 100 is below the lower limit 2400',
    },
  ])('leaves out a target the service cannot hold: $reason', ({ overrides, reason }) => {
    expect(targetColumns(target(overrides))).toEqual({
      columns: NO_TARGET,
      exclusion: { indicator_id: 90776, reason },
    });
  });
});
