import type { TestDb } from '@fphd/db/testing';
import { createLightTestDb } from '@fphd/internal-read-models/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type ExplainedStatement,
  explainIndicatorReadModels,
  findIndicatorId,
  readRunningStatements,
  readTableStats,
  TableLockedError,
} from './diagnostics.ts';
import { rebuildReadModelTables } from './read-models.ts';

let database: TestDb;
let indicatorId: string;
let shortId: string;

async function readModelRowCounts(): Promise<Record<string, number>> {
  const [counts] = await database.sql<Record<string, number>[]>`
    SELECT
      (SELECT count(*)::int FROM available_data WHERE indicator_id = ${indicatorId}) AS available,
      (SELECT count(*)::int FROM observation_range WHERE indicator_id = ${indicatorId}) AS ranges,
      (SELECT count(*)::int FROM observation_series WHERE indicator_id = ${indicatorId}) AS series,
      (SELECT count(*)::int FROM observation_series_batch WHERE indicator_id = ${indicatorId})
        AS batches
  `;
  if (!counts) throw new Error('Expected read-model row counts');
  return counts;
}

/** Holds an ACCESS EXCLUSIVE lock on the table from another session while `check` runs. */
async function withTableLocked(table: string, check: () => Promise<void>): Promise<void> {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked: () => void = () => {};
  const lockTaken = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const holder = database.connect().begin(async (tx) => {
    await tx.unsafe(`LOCK TABLE "${table}" IN ACCESS EXCLUSIVE MODE`);
    locked();
    await held;
  });
  await lockTaken;
  try {
    await check();
  } finally {
    release();
    await holder;
  }
}

// A whole rebuild over the full seed takes close to a minute on CI, against a 60 s timeout, so the
// tests use a copy that keeps one indicator published, the smallest in every read model.
beforeAll(async () => {
  database = await createLightTestDb(1);
  const [indicator] = await database.sql<{ id: string; shortId: number }[]>`
    SELECT c.indicator_id AS id, i.short_id AS "shortId" FROM current_published_version c
    JOIN indicator i ON i.id = c.indicator_id
  `;
  if (!indicator) throw new Error('Expected one published indicator');
  indicatorId = indicator.id;
  shortId = String(indicator.shortId);
});

afterAll(async () => {
  await database?.drop();
});

describe('explainIndicatorReadModels', () => {
  it('plans every read-model write for the indicator and changes nothing', async () => {
    const before = await readModelRowCounts();
    expect(before.series).toBeGreaterThan(0);

    const explained: ExplainedStatement[] = [];
    const count = await explainIndicatorReadModels(database.sql, indicatorId, (plan) =>
      explained.push(plan),
    );
    expect(count).toBe(explained.length);

    const targets = explained.map(({ statement }) =>
      /\b(insert into|delete from) "([a-z_]+)"/i.exec(statement)?.slice(1, 3).join(' '),
    );
    expect(targets).toEqual([
      'delete from available_data',
      'insert into available_data',
      'delete from observation_range',
      'insert into observation_range',
      'delete from observation_series',
      'delete from observation_series_batch',
      'insert into observation_series',
      'insert into observation_series_batch',
    ]);
    for (const { plan } of explained) {
      expect(plan[0]).toMatch(/^(Insert|Delete) on /);
    }
    expect(await readModelRowCounts()).toEqual(before);
  });

  it('gives up quickly while a rebuild holds the read-model tables', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => {};
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const rebuild = database.connect().begin(async (tx) => {
      await rebuildReadModelTables(tx);
      locked();
      await held;
    });
    await lockTaken;

    try {
      await expect(
        explainIndicatorReadModels(database.sql, indicatorId, () => {}, { lockTimeout: '200ms' }),
      ).rejects.toThrow(/read-model tables are locked/);
    } finally {
      release();
      await rebuild;
    }
  });
});

describe('readRunningStatements', () => {
  it("reports another session's statement and what it waits on", async () => {
    const sleeping = database.connect()`SELECT pg_sleep(2)`.execute();
    await new Promise((resolve) => setTimeout(resolve, 300));

    const running = await readRunningStatements(database.sql);

    const sleeper = running.find(({ query }) => query?.includes('pg_sleep'));
    expect(sleeper).toMatchObject({ state: 'active', waitEvent: 'PgSleep', blockedBy: [] });
    expect(sleeper?.statementSeconds).toBeGreaterThan(0);
    await sleeping;
  });
});

describe('readTableStats', () => {
  it('reports the tables a rebuild reads and writes', async () => {
    const stats = await readTableStats(database.sql);

    expect(stats.map(({ table }) => table)).toEqual(
      expect.arrayContaining([
        'observation',
        'dimension_value',
        'dimension_value_age_range',
        'observation_series',
        'available_data',
      ]),
    );
    const observation = stats.find(({ table }) => table === 'observation');
    expect(observation?.totalBytes).toBeGreaterThan(0);
  });

  it('gives up quickly while another session holds a table locked against reads', async () => {
    await withTableLocked('observation', async () => {
      await expect(readTableStats(database.sql, { lockTimeout: '200ms' })).rejects.toBeInstanceOf(
        TableLockedError,
      );
    });
  });
});

describe('findIndicatorId', () => {
  it('finds an indicator by its UUID or its short id, and nothing for an unknown one', async () => {
    expect(await findIndicatorId(database.sql, indicatorId)).toBe(indicatorId);
    expect(await findIndicatorId(database.sql, shortId)).toBe(indicatorId);
    expect(await findIndicatorId(database.sql, '0b6f5c1e-3a52-4c8e-9d1f-6f2a7b8c9d0e')).toBe(
      undefined,
    );
  });

  it('gives up quickly while another session holds the indicator table locked', async () => {
    await withTableLocked('indicator', async () => {
      await expect(
        findIndicatorId(database.sql, shortId, { lockTimeout: '200ms' }),
      ).rejects.toBeInstanceOf(TableLockedError);
    });
  });
});
