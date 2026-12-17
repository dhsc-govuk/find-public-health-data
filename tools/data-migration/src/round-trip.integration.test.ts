import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { schema } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import { applyDataMigration, rebuildReadModels, sha256 } from '@fphd/db-operations';
import {
  baselineManifestSchema,
  DATA_MIGRATION_NULL,
  dataMigrationManifestSchema,
  incrementalManifestSchema,
} from '@fphd/db-operations/data-migration-contract';
import type postgres from 'postgres';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { createIncremental } from './diff.ts';
import { type ExportRow, TableWriter } from './pholio/table-writer.ts';
import { deterministicUuid, prepareBaseline } from './prepare-baseline.ts';
import { TABLES } from './tables.ts';
import { verifyPackageFiles } from './verify.ts';

const { SYSTEM_USER_IDS } = schema;

let database: TestDb;
let sql: postgres.Sql;
let directory: string;
let topicId: string;

beforeEach(async () => {
  database = await createTestDb({ template: 'core' });
  sql = database.sql;
  const [topic] = await sql<{ id: string }[]>`SELECT id FROM topic ORDER BY id LIMIT 1`;
  if (!topic) throw new Error('Core topics are missing');
  topicId = topic.id;
  directory = await mkdtemp(join(tmpdir(), 'fphd-exporter-round-trip-'));
});

afterEach(async () => {
  await database?.drop();
  if (directory) await rm(directory, { recursive: true });
});

async function snapshot(
  id: string,
  cutoff: string,
  observations: ExportRow[],
  withdrawn = false,
  dataUpdatedAt: string | null = null,
  publishedFrom: string | null = '2026-01-01',
) {
  const out = join(directory, id);
  await mkdir(out);
  const enteredAt = '2026-01-01T00:00:00Z';
  const rows: Partial<Record<(typeof TABLES)[number], ExportRow[]>> = {
    dimension_type: [{ id: 1, name: 'Sex', dimension_class: 'core', is_required: false }],
    dimension_value: [
      { id: 1, dimension_type_id: 1, name: 'Female', sort_order: 0, is_aggregate: false },
    ],
    area_type: [{ id: 1, name: 'England', hierarchy_type: 'Administrative' }],
    area: [
      {
        id: 1,
        code: 'E92000001',
        name: 'England',
        area_type_id: 1,
        valid_from: null,
        valid_to: null,
        is_current: true,
      },
    ],
    indicator: [{ id: 108, created_at: enteredAt, data_updated_at: dataUpdatedAt }],
    indicator_version: [
      {
        id: 108,
        indicator_id: 108,
        status: 'published',
        is_locked: true,
        published_at: enteredAt,
        name: 'Round trip indicator',
        update_frequency: 'other',
        published_from: publishedFrom,
        update_frequency_text: '<p>Academic year</p><p>Published in winter.</p>',
        upload_batch_id: 108,
        data_table_confirmed_at: enteredAt,
        created_at: enteredAt,
        updated_at: enteredAt,
        created_by: 'pholio-migration',
        updated_by: 'pholio-migration',
      },
    ],
    upload_batch: [
      {
        id: 108,
        indicator_id: 108,
        indicator_version_id: 108,
        original_filename: 'pholio-migration',
        uploaded_by: 'pholio-migration',
        uploaded_at: enteredAt,
        status: 'processed',
      },
    ],
    observation: observations.map((row) => ({
      indicator_id: 108,
      area_id: 1,
      upload_batch_id: 108,
      dimension_key: '1',
      is_current_series: true,
      created_at: enteredAt,
      created_by: 'pholio-migration',
      ...row,
    })),
    observation_dimension: observations.map((row) => ({
      observation_id: row.id,
      dimension_value_id: 1,
      dimension_type_id: 1,
    })),
  };
  if (withdrawn) {
    rows.indicator = [];
    rows.indicator_version = [];
    rows.upload_batch = [];
  }
  rows.indicator?.push({
    id: 109,
    created_at: enteredAt,
    data_updated_at: '2026-09-15T10:00:00.000Z',
  });
  rows.indicator_version?.push({
    id: 109,
    indicator_id: 109,
    status: 'published',
    is_locked: true,
    published_at: enteredAt,
    name: 'Retained indicator',
    upload_batch_id: null,
    data_table_confirmed_at: null,
    created_at: enteredAt,
    updated_at: enteredAt,
    created_by: 'pholio-migration',
    updated_by: 'pholio-migration',
  });
  const tables: Record<string, Awaited<ReturnType<TableWriter['close']>>> = {};
  for (const table of TABLES) {
    const writer = new TableWriter(out, table);
    await writer.writeAll(rows[table] ?? []);
    tables[table] = await writer.close();
  }
  await writeFile(
    join(out, 'source-manifest.json'),
    JSON.stringify({
      source: {
        system: 'fingertips',
        environment: 'live',
        database: 'pholio',
        snapshot_at: cutoff,
        cutoff_at: cutoff,
      },
      exported_indicators: withdrawn ? 1 : 2,
      indicator_selection: { kind: 'approved', indicators: withdrawn ? [109] : [108, 109] },
      excluded_non_approved_indicators: 0,
      excluded_future_observations: 0,
      source_csv_null: DATA_MIGRATION_NULL,
      tables,
    }),
  );
  const relationships = join(out, 'reviewed.json');
  await writeFile(
    relationships,
    JSON.stringify({
      indicators: withdrawn ? [109] : [108, 109],
      indicatorTopics: [
        ...(withdrawn ? [] : [{ fingertipsId: 108, topicId }]),
        { fingertipsId: 109, topicId },
      ],
    }),
  );
  const prepared = `${out}-prepared`;
  await prepareBaseline(out, id, relationships, prepared);
  return prepared;
}

async function apply(out: string) {
  const manifest = dataMigrationManifestSchema.parse(
    JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')),
  );
  await verifyPackageFiles(out, manifest);
  const digest = await sha256(join(out, 'manifest.json'));
  const result = await sql.begin((tx) => applyDataMigration(tx, out, manifest, digest));
  await rebuildReadModels(sql);
  return result;
}

it('imports baseline dates, date-only corrections, observations and withdrawal', async () => {
  const first = await snapshot('baseline-1', '2026-10-01T00:00:00Z', [
    { id: 2, from_date: '2025-01-01', to_date: '2025-12-31', value: 10 },
    { id: 4, from_date: '2026-01-01', to_date: '2026-12-31', value: 11 },
  ]);
  await apply(first);
  expect(
    await sql`SELECT valid_from, valid_to, is_current FROM published.area WHERE code = 'E92000001'`,
    // Validity comes from the core geography, which the package leaves as it is.
  ).toEqual([{ valid_from: new Date('2009-01-01'), valid_to: null, is_current: true }]);
  const [version] = await sql<
    { batch: string; confirmed: boolean; owner: string; locked: boolean }[]
  >`
    SELECT v.upload_batch_id AS batch, v.data_table_confirmed_at IS NOT NULL AS confirmed,
      b.indicator_version_id AS owner, v.is_locked AS locked
    FROM indicator_version v JOIN upload_batch b ON b.id = v.upload_batch_id
  `;
  expect(version).toEqual({
    batch: deterministicUuid('upload_batch', '108'),
    confirmed: true,
    owner: deterministicUuid('indicator_version', '108'),
    locked: true,
  });
  expect(
    await sql`SELECT update_frequency, update_frequency_text FROM published.indicator WHERE short_id = 108`,
  ).toEqual([
    { update_frequency: 'other', update_frequency_text: 'Academic year\nPublished in winter.' },
  ]);
  const [female] = await sql<{ id: string }[]>`
    SELECT value.id FROM dimension_value value JOIN dimension_type type ON type.id = value.dimension_type_id
    WHERE type.name = 'Sex' AND value.name = 'Female'
  `;
  expect(
    await sql`SELECT published_from::text FROM indicator_version WHERE name = 'Round trip indicator'`,
  ).toEqual([{ published_from: '2026-01-01' }]);
  expect(await sql`SELECT value FROM published.observation ORDER BY id`).toEqual([{ value: 11 }]);
  expect(await sql`SELECT value, dimension_key FROM observation ORDER BY id`).toEqual([
    { value: 10, dimension_key: female?.id },
    { value: 11, dimension_key: female?.id },
  ]);
  expect((await sql`SELECT id FROM published.observation`).length).toBe(1);

  const publishedDates = async () =>
    (
      await sql<{ short_id: number; data_updated_at: Date | null }[]>`
      SELECT short_id, data_updated_at FROM published.indicator ORDER BY short_id
    `
    ).map((row) => ({
      shortId: row.short_id,
      updatedAt: row.data_updated_at?.toISOString() ?? null,
    }));
  expect(await publishedDates()).toEqual([
    { shortId: 108, updatedAt: null },
    { shortId: 109, updatedAt: '2026-09-15T10:00:00.000Z' },
  ]);
  const correctedDate = '2026-10-10T09:30:00.000Z';
  const dated = await snapshot(
    'date-correction',
    '2026-10-15T00:00:00Z',
    [
      { id: 2, from_date: '2025-01-01', to_date: '2025-12-31', value: 10 },
      { id: 4, from_date: '2026-01-01', to_date: '2026-12-31', value: 11 },
    ],
    false,
    correctedDate,
  );
  const dateIncrement = join(directory, 'date-increment');
  await createIncremental(first, dated, dateIncrement, 'date-correction');
  const dateManifest = incrementalManifestSchema.parse(
    JSON.parse(await readFile(join(dateIncrement, 'manifest.json'), 'utf8')),
  );
  expect(dateManifest.tables.indicator?.upserts.rows).toBe(1);
  expect(dateManifest.tables.observation?.upserts.rows).toBe(0);
  expect(dateManifest.tables.indicator_version?.upserts.rows).toBe(0);
  await apply(dateIncrement);
  expect(await publishedDates()).toEqual([
    { shortId: 108, updatedAt: correctedDate },
    { shortId: 109, updatedAt: '2026-09-15T10:00:00.000Z' },
  ]);

  const current = await snapshot(
    'increment-2',
    '2026-11-01T00:00:00Z',
    [
      { id: 2, from_date: '2025-01-01', to_date: '2025-12-31', value: 20 },
      { id: 6, from_date: '2027-01-01', to_date: '2027-12-31', value: 30 },
    ],
    false,
    correctedDate,
    null,
  );
  const increment = join(directory, 'increment');
  await createIncremental(dated, current, increment, 'increment-2');
  await apply(increment);
  expect(
    (await sql`SELECT value FROM published.observation ORDER BY id`).map((row) => row.value),
  ).toEqual([20, 30]);
  expect((await sql`SELECT * FROM data_migration`).length).toBe(3);
  expect((await publishedDates())[0]?.updatedAt).toBe(correctedDate);
  const manifest = baselineManifestSchema.parse(
    JSON.parse(await readFile(join(current, 'manifest.json'), 'utf8')),
  );
  expect(manifest.tables.observation?.rows).toBe(2);

  const withdrawn = await snapshot('increment-3', '2026-12-01T00:00:00Z', [], true);
  const withdrawal = join(directory, 'withdrawal');
  await createIncremental(current, withdrawn, withdrawal, 'increment-3');
  await apply(withdrawal);
  for (const table of ['upload_batch', 'observation', 'observation_dimension', 'available_data']) {
    expect(await sql.unsafe(`SELECT count(*)::int AS count FROM ${table}`)).toEqual([{ count: 0 }]);
  }
  expect(await sql`SELECT short_id FROM published.indicator`).toEqual([{ short_id: 109 }]);
  expect(await sql`SELECT count(*)::int AS count FROM indicator_version_topic`).toEqual([
    { count: 1 },
  ]);
  expect(await sql`SELECT id FROM published.observation`).toEqual([]);
  expect((await sql`SELECT id FROM data_migration`).length).toBe(4);
});

it('catches a held indicator up only from the snapshot its increment was built from', async () => {
  const dates = { from_date: '2025-01-01', to_date: '2025-12-31' };
  const first = await snapshot('baseline-1', '2026-10-01T00:00:00Z', [
    { id: 2, ...dates, value: 10 },
  ]);
  await apply(first);
  const [draft] = await sql<{ id: string }[]>`
    INSERT INTO indicator_version (indicator_id, name, slug, created_by, updated_by)
    SELECT v.indicator_id, 'Draft', v.slug, ${SYSTEM_USER_IDS.testSeed}, ${SYSTEM_USER_IDS.testSeed}
    FROM indicator_version v WHERE v.name = 'Round trip indicator' RETURNING id
  `;
  if (!draft) throw new Error('Missing publisher draft');
  const second = await snapshot('increment-2', '2026-11-01T00:00:00Z', [
    { id: 2, ...dates, value: 20 },
  ]);
  const increment = join(directory, 'increment');
  await createIncremental(first, second, increment, 'increment-2');
  expect(await apply(increment)).toMatchObject({ applied: true, heldIndicators: [108] });
  await sql`DELETE FROM indicator_version WHERE id = ${draft.id}`;

  const reviewedAgain = join(directory, 'reviewed-again.json');
  await writeFile(
    reviewedAgain,
    JSON.stringify({
      indicators: [108, 109],
      areaContextIndicators: [108],
      indicatorTopics: [{ fingertipsId: 109, topicId }],
    }),
  );
  const rebuilt = join(directory, 'rebuilt');
  await prepareBaseline(join(directory, 'increment-2'), 'increment-2', reviewedAgain, rebuilt);
  await expect(apply(rebuilt)).rejects.toThrow('not the snapshot that increment-2 was built from');
  expect(await sql`SELECT value FROM observation`).toEqual([{ value: 10 }]);

  expect(await apply(second)).toMatchObject({ applied: true, caughtUp: [108] });
  expect(await sql`SELECT value FROM observation`).toEqual([{ value: 20 }]);
});
