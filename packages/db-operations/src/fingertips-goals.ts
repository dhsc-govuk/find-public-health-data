import type postgres from 'postgres';

/**
 * The columns a Fingertips version carries for its target, which the service holds as the
 * version's policy goal in indicator_version_goal. A file without them gives its versions no goal.
 */
export const FINGERTIPS_GOAL_COLUMNS = [
  'goal_lower_comparison',
  'goal_lower_value',
  'goal_upper_comparison',
  'goal_upper_value',
  'goal_polarity',
] as const;

/** The column definitions a staged version table adds for the goal columns. */
export const FINGERTIPS_GOAL_COLUMN_DEFINITIONS =
  'ADD COLUMN goal_lower_comparison text, ADD COLUMN goal_lower_value double precision, ' +
  'ADD COLUMN goal_upper_comparison text, ADD COLUMN goal_upper_value double precision, ' +
  'ADD COLUMN goal_polarity text';

/**
 * Gives each staged version, already inserted, the policy goal its target columns describe, and
 * answers how many goals it wrote. A Fingertips indicator has at most one target, so a goal is
 * always the version's first. The versions' earlier goals go first, so a version imported again
 * holds only the goal it now carries, and one whose target was removed holds none.
 */
export async function applyFingertipsGoals(
  tx: postgres.TransactionSql,
  staged: string,
): Promise<number> {
  await tx.unsafe(`
    DELETE FROM indicator_version_goal
    WHERE indicator_version_id IN (SELECT id FROM "${staged}")
  `);
  const goals = await tx.unsafe(`
    INSERT INTO indicator_version_goal
      (indicator_version_id, position, lower_comparison, lower_value, upper_comparison,
        upper_value, polarity)
    SELECT s.id, 0, s.goal_lower_comparison, s.goal_lower_value, s.goal_upper_comparison,
      s.goal_upper_value, s.goal_polarity
    FROM "${staged}" s
    WHERE s.goal_lower_value IS NOT NULL
  `);
  return goals.count;
}
