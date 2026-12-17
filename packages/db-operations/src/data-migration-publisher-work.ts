import { schema } from '@fphd/db';
import type postgres from 'postgres';

import { MIGRATION_USER_ID } from './data-migration-actors.ts';

const { UNPUBLISHED_STATUS_LITERALS } = schema;

interface HeldOwner {
  /** Joins from the staged row `s` to `t`, the row it changes, and to the held owner of that. */
  joins: string;
  /** The held indicator that owns the row already in the table. */
  existing: string;
  /** Whether the staged row names its indicator. A delete stage holds keys only. */
  namesIndicator: boolean;
}

/** Finds the owner through the row of `table` that the staged `column` names. */
function ownedThrough(table: string, column: 'id' | 'observation_id'): HeldOwner {
  return {
    joins: `
      LEFT JOIN "${table}" t ON t.id = s.${column}
      LEFT JOIN migration_held_indicator h ON h.id = t.indicator_id
      LEFT JOIN data_migration_held_row withheld
        ON withheld.table_name = '${table}' AND withheld.row_id = s.${column}
    `,
    // A withheld row that later reached the table under another indicator is that indicator's.
    existing: 'CASE WHEN t.id IS NULL THEN withheld.indicator_id ELSE h.id END',
    namesIndicator: column === 'id',
  };
}

const HELD_OWNERS: Record<string, HeldOwner> = {
  indicator: {
    joins: `
      LEFT JOIN indicator t ON t.id = s.id
      LEFT JOIN migration_held_indicator h ON h.id = t.id
    `,
    existing: 'h.id',
    namesIndicator: false,
  },
  indicator_version: ownedThrough('indicator_version', 'id'),
  indicator_grouping: ownedThrough('indicator_grouping', 'id'),
  upload_batch: ownedThrough('upload_batch', 'id'),
  observation: ownedThrough('observation', 'id'),
  observation_dimension: ownedThrough('observation', 'observation_id'),
  observation_note: ownedThrough('observation', 'observation_id'),
};

/** Whether a publisher has worked on the indicator `i`. */
const HAS_PUBLISHER_WORK = `EXISTS (
  SELECT 1 FROM indicator_version v
  WHERE v.indicator_id = i.id AND (
    v.status IN (${UNPUBLISHED_STATUS_LITERALS})
    OR v.created_by IS DISTINCT FROM '${MIGRATION_USER_ID}'
    OR v.updated_by IS DISTINCT FROM '${MIGRATION_USER_ID}'
  )
)`;

/**
 * Whether the indicator `i`, once held, can be rebuilt from the source. Rebuilding replaces its
 * uploads and observations too, so any a publisher uploaded keep it held.
 */
const CAN_CATCH_UP = `NOT ${HAS_PUBLISHER_WORK} AND NOT EXISTS (
  SELECT 1 FROM upload_batch b
  WHERE b.indicator_id = i.id AND b.uploaded_by IS DISTINCT FROM '${MIGRATION_USER_ID}'
)`;

/**
 * Finds the indicators an increment must leave alone: those a publisher has worked on, and those
 * an earlier increment held. Returns their short ids. Call it once publishers are locked out.
 */
export async function findHeldIndicators(tx: postgres.TransactionSql): Promise<number[]> {
  await tx`
    CREATE TEMP TABLE migration_held_indicator ON COMMIT DROP AS
    SELECT i.id, i.short_id FROM indicator i
    WHERE i.id IN (SELECT indicator_id FROM data_migration_held_indicator)
      OR ${tx.unsafe(HAS_PUBLISHER_WORK)}
  `;
  await tx`CREATE UNIQUE INDEX ON migration_held_indicator (id)`;
  await tx`ANALYZE migration_held_indicator`;
  const held = await tx<{ shortId: number }[]>`
    SELECT short_id AS "shortId" FROM migration_held_indicator ORDER BY short_id
  `;
  return held.map(({ shortId }) => shortId);
}

/**
 * Takes the held indicators' rows out of a stage, so the increment leaves those indicators as they
 * are, and records which indicators missed a change. Returns how many rows it took out.
 */
export async function withholdPublisherRows(
  tx: postgres.TransactionSql,
  table: string,
  stage: string,
  phase: 'upsert' | 'delete',
  migrationId: string,
): Promise<number> {
  const owner = HELD_OWNERS[table];
  if (owner === undefined) return 0;
  const [any] = await tx<{ held: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM migration_held_indicator) AS held
  `;
  if (!any?.held) return 0;

  const namesIndicator = phase === 'upsert' && owner.namesIndicator;
  const joins = namesIndicator
    ? `${owner.joins} LEFT JOIN migration_held_indicator named ON named.id = s.indicator_id`
    : owner.joins;
  if (namesIndicator) {
    const [moved] = await tx.unsafe<{ count: number }[]>(`
      SELECT count(*)::int AS count FROM "${stage}" s ${joins}
      WHERE t.id IS NOT NULL AND named.id IS DISTINCT FROM h.id
    `);
    if (moved?.count) {
      throw new Error(
        `Data migration would move ${moved.count} ${table} rows between an indicator a publisher has worked on and another`,
      );
    }
  }

  await tx.unsafe(`
    CREATE TEMP TABLE migration_withheld ON COMMIT DROP AS
    SELECT * FROM (
      SELECT s.ctid AS stage_row, t.id IS NULL AS is_new,
        ${namesIndicator ? 'named.id' : owner.existing} AS indicator_id
      FROM "${stage}" s ${joins}
    ) owned WHERE indicator_id IS NOT NULL
  `);
  await tx`
    INSERT INTO data_migration_held_indicator (indicator_id, since_migration_id)
    SELECT DISTINCT indicator_id, ${migrationId} FROM migration_withheld
    ON CONFLICT DO NOTHING
  `;
  if (namesIndicator) {
    await tx.unsafe(`
      INSERT INTO data_migration_held_row (table_name, row_id, indicator_id)
      SELECT '${table}', s.id, w.indicator_id FROM "${stage}" s
      JOIN migration_withheld w ON w.stage_row = s.ctid WHERE w.is_new
      ON CONFLICT (table_name, row_id) DO UPDATE SET indicator_id = EXCLUDED.indicator_id
    `);
  }
  const { count } = await tx.unsafe(
    `DELETE FROM "${stage}" WHERE ctid IN (SELECT stage_row FROM migration_withheld)`,
  );
  await tx`DROP TABLE migration_withheld`;
  return count;
}

/**
 * Keeps the data sources a held indicator still names, which the source may drop once its own copy
 * of that indicator has moved off them.
 */
export async function keepSourcesOfHeldIndicators(tx: postgres.TransactionSql): Promise<void> {
  await tx`
    DELETE FROM data_migration_delete_data_source WHERE id IN (
      SELECT v.data_source_id FROM indicator_version v
      JOIN migration_held_indicator h ON h.id = v.indicator_id
    )
  `;
}

/**
 * The short ids of the indicators that have missed at least one Fingertips change, and of those
 * among them no publisher is working on any more, which can catch up.
 */
export async function readHeldIndicators(
  tx: postgres.TransactionSql,
): Promise<{ heldIndicators: number[]; readyToCatchUp: number[] }> {
  const held = await tx<{ shortId: number; ready: boolean }[]>`
    SELECT i.short_id AS "shortId", (${tx.unsafe(CAN_CATCH_UP)}) AS ready
    FROM data_migration_held_indicator h
    JOIN indicator i ON i.id = h.indicator_id ORDER BY i.short_id
  `;
  return {
    heldIndicators: held.map(({ shortId }) => shortId),
    readyToCatchUp: held.filter(({ ready }) => ready).map(({ shortId }) => shortId),
  };
}

/** Stages the held indicators that can catch up. Call it once publishers are locked out. */
export async function stageReadyIndicators(
  tx: postgres.TransactionSql,
): Promise<{ id: string; shortId: number }[]> {
  await tx`
    CREATE TEMP TABLE migration_ready_indicator ON COMMIT DROP AS
    SELECT i.id, i.short_id FROM indicator i
    JOIN data_migration_held_indicator h ON h.indicator_id = i.id
    WHERE ${tx.unsafe(CAN_CATCH_UP)}
  `;
  await tx`ANALYZE migration_ready_indicator`;
  return tx<{ id: string; shortId: number }[]>`
    SELECT id, short_id AS "shortId" FROM migration_ready_indicator ORDER BY short_id
  `;
}
