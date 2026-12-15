import type postgres from 'postgres';
import { describe, expect, it } from 'vitest';

import {
  INDICATOR_ID,
  VERSION_COLUMNS,
  VERSION_ID,
  VERSION_ROW,
} from './data-migration.testing.ts';
import { dataMigrationTestDb } from './data-migration-db.testing.ts';
import { FINGERTIPS_GOAL_COLUMNS } from './fingertips-goals.ts';

type Goal = [string, number, string | null, number | null, string];

const RANGE_GOAL: Goal = ['less-than', 2400, 'more-than-or-equal', 3250, 'higher-is-better'];
const SINGLE_GOAL: Goal = ['less-than-or-equal', 1.161, null, null, 'lower-is-better'];

/** The fixture's version with its Fingertips target, or with none. */
function versionWithGoal(goal: Goal | null) {
  return {
    columns: [...VERSION_COLUMNS, 'has_goal_benchmark', ...FINGERTIPS_GOAL_COLUMNS],
    rows: [[...VERSION_ROW, goal ? 't' : null, ...(goal ?? [null, null, null, null, null])]],
  };
}

async function goals(sql: postgres.Sql, versionId: string) {
  return sql`
    SELECT g.position, g.lower_comparison, g.lower_value, g.upper_comparison, g.upper_value,
      g.polarity, g.policy_detail, v.has_goal_benchmark
    FROM indicator_version v
    LEFT JOIN indicator_version_goal g ON g.indicator_version_id = v.id
    WHERE v.id = ${versionId}
  `;
}

describe('Fingertips targets in a data migration', () => {
  const db = dataMigrationTestDb();

  it('gives a baseline version the policy goal its target describes', async () => {
    await db.baseline({ upserts: { indicator_version: versionWithGoal(RANGE_GOAL) } });

    expect(await goals(db.sql, VERSION_ID)).toEqual([
      {
        position: 0,
        lower_comparison: 'less-than',
        lower_value: 2400,
        upper_comparison: 'more-than-or-equal',
        upper_value: 3250,
        polarity: 'higher-is-better',
        policy_detail: null,
        has_goal_benchmark: true,
      },
    ]);
  });

  it('replaces the goal when an increment changes the target, and removes it with the target', async () => {
    await db.baseline({ upserts: { indicator_version: versionWithGoal(RANGE_GOAL) } });

    await db.apply({ upserts: { indicator_version: versionWithGoal(SINGLE_GOAL) } });
    expect(await goals(db.sql, VERSION_ID)).toEqual([
      {
        position: 0,
        lower_comparison: 'less-than-or-equal',
        lower_value: 1.161,
        upper_comparison: null,
        upper_value: null,
        polarity: 'lower-is-better',
        policy_detail: null,
        has_goal_benchmark: true,
      },
    ]);

    await db.apply({
      migrationId: 'increment-3',
      predecessor: 'increment-2',
      cutoffAt: '2026-09-23T10:00:00Z',
      upserts: { indicator_version: versionWithGoal(null) },
    });
    expect(await goals(db.sql, VERSION_ID)).toEqual([
      expect.objectContaining({ position: null, has_goal_benchmark: null }),
    ]);
  });

  it('gives no goal to versions from a file without the target columns', async () => {
    await db.baseline();

    expect(await goals(db.sql, VERSION_ID)).toEqual([
      expect.objectContaining({ position: null, has_goal_benchmark: null }),
    ]);
  });

  it('deletes the goal with a version the source withdraws', async () => {
    await db.baseline({ upserts: { indicator_version: versionWithGoal(RANGE_GOAL) } });

    await db.apply({
      deletes: { indicator: [INDICATOR_ID], indicator_version: [VERSION_ID] },
      relationships: { indicators: [], indicatorTopics: [] },
    });
    expect(await db.sql`SELECT * FROM indicator_version_goal`).toEqual([]);
  });
});
