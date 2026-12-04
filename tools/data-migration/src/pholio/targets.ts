import type { GoalPolarity } from '@fphd/utils/polarity';
import type { GoalLowerComparison, GoalUpperComparison } from '@fphd/utils/policy-goal';

import type { PholioRow } from './source.ts';

/**
 * An indicator's target: its row of L_Targets, through IndicatorMetadata.TargetID. FoundTargetID is
 * L_Targets' own id, null when the indicator names a target that L_Targets doesn't hold.
 */
export interface PholioTarget extends PholioRow {
  IndicatorID: number;
  TargetID: number;
  FoundTargetID: number | null;
  LowerLimit: number | null;
  UpperLimit: number | null;
  BespokeTargetKey: string | null;
  PolarityId: number | null;
  UseCIsForLimitComparison: boolean | null;
}

/** The goal columns of a version, and its answer to whether it has a goal benchmark. */
export interface TargetColumns {
  has_goal_benchmark: true | null;
  goal_lower_comparison: GoalLowerComparison | null;
  goal_lower_value: number | null;
  goal_upper_comparison: GoalUpperComparison | null;
  goal_upper_value: number | null;
  goal_polarity: GoalPolarity | null;
}

/** A target the export leaves out, with the reason. */
export interface TargetExclusion {
  indicator_id: number;
  reason: string;
}

export const NO_TARGET: TargetColumns = {
  has_goal_benchmark: null,
  goal_lower_comparison: null,
  goal_lower_value: null,
  goal_upper_comparison: null,
  goal_upper_value: null,
  goal_polarity: null,
};

// Fingertips' PolarityIds: RagLowIsGood and RagHighIsGood. Its other polarities give no target.
const GOAL_POLARITY_BY_ID: ReadonlyMap<number, GoalPolarity> = new Map([
  [0, 'lower-is-better'],
  [1, 'higher-is-better'],
]);

/**
 * The policy goal a Fingertips target gives, judged as Fingertips judges it, or the reason the
 * export leaves it out.
 *
 * Fingertips' RangeTargetComparer puts a value below the lower limit in the lower band and a value
 * at or above the upper limit in the upper band. With equal limits that leaves one boundary, below
 * which is the lower band. Its SingleValueTargetComparer counts a value at the limit as meeting it:
 * at or above for higher is better, at or below for lower is better. A single-limit target that
 * compares confidence intervals has a "similar" result the service's goal can't give. A bespoke
 * target follows a rule, not fixed limits. The export leaves both out, with any target the
 * service's goal can't hold, and the source manifest lists them.
 */
export function targetColumns(target: PholioTarget | undefined): {
  columns: TargetColumns;
  exclusion: TargetExclusion | null;
} {
  if (target === undefined) return { columns: NO_TARGET, exclusion: null };
  const leaveOut = (reason: string) => ({
    columns: NO_TARGET,
    exclusion: { indicator_id: target.IndicatorID, reason },
  });
  if (target.FoundTargetID === null) return leaveOut(`target ${target.TargetID} not found`);
  const { LowerLimit: lower, UpperLimit: upper } = target;
  if (target.BespokeTargetKey !== null && target.BespokeTargetKey.trim() !== '')
    return leaveOut(`bespoke target ${target.BespokeTargetKey}`);
  const polarity =
    target.PolarityId === null ? undefined : GOAL_POLARITY_BY_ID.get(target.PolarityId);
  if (polarity === undefined) return leaveOut(`target polarity ${target.PolarityId} is not RAG`);
  if (lower === null || !Number.isFinite(lower)) return leaveOut('target has no lower limit');
  if (upper !== null && !(Number.isFinite(upper) && upper >= lower))
    return leaveOut(`target upper limit ${upper} is below the lower limit ${lower}`);

  if (upper !== null && upper > lower) {
    return {
      columns: {
        has_goal_benchmark: true,
        goal_lower_comparison: 'less-than',
        goal_lower_value: lower,
        goal_upper_comparison: 'more-than-or-equal',
        goal_upper_value: upper,
        goal_polarity: polarity,
      },
      exclusion: null,
    };
  }
  if (upper === null && target.UseCIsForLimitComparison === true)
    return leaveOut('single-limit target compares confidence intervals');
  // A value at a single limit meets it. Equal limits put a value at the boundary in the upper band.
  const meetsAtLimit = upper === null && polarity === 'lower-is-better';
  return {
    columns: {
      has_goal_benchmark: true,
      goal_lower_comparison: meetsAtLimit ? 'less-than-or-equal' : 'less-than',
      goal_lower_value: lower,
      goal_upper_comparison: null,
      goal_upper_value: null,
      goal_polarity: polarity,
    },
    exclusion: null,
  };
}
