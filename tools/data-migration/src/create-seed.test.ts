import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import {
  baselineManifestSchema,
  DATA_MIGRATION_FORMAT_VERSION,
  DATA_MIGRATION_NULL,
  DATA_MIGRATION_SCHEMA,
} from '@fphd/db-operations/data-migration-contract';
import { afterEach, describe, expect, it } from 'vitest';

import { createSeed } from './create-seed.ts';
import { encodeRow } from './csv.ts';
import { fileRecord } from './files.ts';
import { TABLES } from './tables.ts';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

type Rows = { header: string[]; rows: string[][] };

// A baseline with three indicators. Indicator 1 is kept from 2015, indicator 2 for every year
// and indicator 3 not at all. Areas are England, a current local authority, a former one, a
// current area of a group the seed drops and a current local authority nothing observes.
const FIXTURE: Record<string, Rows> = {
  area_type: {
    header: ['id', 'display_group'],
    rows: [
      ['type-england', DATA_MIGRATION_NULL],
      ['type-la', 'Local authorities'],
      ['type-msoa', 'Middle layer super output areas'],
    ],
  },
  area: {
    header: ['id', 'code', 'area_type_id', 'is_current'],
    rows: [
      ['area-england', 'E92000001', 'type-england', 't'],
      ['area-la', 'E06000001', 'type-la', 't'],
      ['area-la-old', 'E07000001', 'type-la', 'f'],
      ['area-msoa', 'E02000001', 'type-msoa', 't'],
      ['area-la-unobserved', 'E06000002', 'type-la', 't'],
    ],
  },
  area_relationship: {
    header: ['parent_area_id', 'child_area_id'],
    rows: [
      ['area-england', 'area-la'],
      ['area-england', 'area-la-unobserved'],
    ],
  },
  data_source: { header: ['id', 'name'], rows: [['source-1', 'Source, with "quotes"']] },
  indicator: {
    header: ['id', 'short_id'],
    rows: [
      ['indicator-1', '1'],
      ['indicator-2', '2'],
      ['indicator-3', '3'],
    ],
  },
  indicator_version: {
    header: ['id', 'indicator_id', 'definition'],
    rows: [
      ['version-1', 'indicator-1', 'Line one\nline two'],
      ['version-3', 'indicator-3', DATA_MIGRATION_NULL],
    ],
  },
  observation: {
    header: ['id', 'indicator_id', 'area_id', 'from_date', 'value'],
    rows: [
      ['obs-1-early', 'indicator-1', 'area-england', '2014-04-01', '1.5'],
      ['obs-1-la', 'indicator-1', 'area-la', '2016-04-01', DATA_MIGRATION_NULL],
      ['obs-2-old-la', 'indicator-2', 'area-la-old', '2010-01-01', '2'],
      ['obs-2-england', 'indicator-2', 'area-england', '2001-01-01', '3'],
      ['obs-2-msoa', 'indicator-2', 'area-msoa', '2016-01-01', '4'],
      ['obs-3-england', 'indicator-3', 'area-england', '2016-01-01', '5'],
    ],
  },
  observation_dimension: {
    header: ['observation_id', 'dimension_type_id'],
    rows: [
      ['obs-1-la', 'dimension-1'],
      ['obs-3-england', 'dimension-1'],
    ],
  },
  observation_note: {
    header: ['observation_id', 'note_type_id'],
    rows: [
      ['obs-1-early', 'note-1'],
      ['obs-2-england', 'note-1'],
    ],
  },
};

function encode({ header, rows }: Rows): Buffer {
  return gzipSync([encodeRow(header), ...rows.map((row) => encodeRow(row, true))].join(''));
}

async function baseline(fixture = FIXTURE): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'fphd-seed-source-'));
  directories.push(directory);
  const tables: Record<string, Awaited<ReturnType<typeof fileRecord>>> = {};
  for (const table of TABLES) {
    const file = `${table}.csv.gz`;
    const content = fixture[table] ?? { header: ['id'], rows: [] };
    await writeFile(join(directory, file), encode(content));
    tables[table] = await fileRecord(join(directory, file), file, content.rows.length);
  }
  const topic = '019f93b8-2b47-75d0-b03a-edc56969334f';
  await writeFile(
    join(directory, 'indicator-relationships.json'),
    JSON.stringify({
      indicators: [1, 2, 3],
      areaContextIndicators: [],
      indicatorTopics: [
        { topicId: topic, fingertipsId: 1 },
        { topicId: topic, fingertipsId: 3 },
      ],
      indicatorSubtopics: [],
      indicatorDataUpdatedAt: {},
      indicatorClassifications: [],
    }),
  );
  const metadata = (indicator_id: number) => ({
    indicator_id,
    profile_id: 10,
    name: `Indicator ${indicator_id}`,
    frequency: null,
    structured_frequency: null,
  });
  await writeFile(
    join(directory, 'manifest.json'),
    JSON.stringify({
      format_version: DATA_MIGRATION_FORMAT_VERSION,
      schema: DATA_MIGRATION_SCHEMA,
      migration_id: 'baseline-1',
      kind: 'baseline',
      predecessor: null,
      source: {
        system: 'fingertips',
        environment: 'live',
        database: 'source',
        snapshot_at: '2026-11-28T11:50:41.452Z',
        cutoff_at: '2026-11-28T11:50:41.452Z',
        profile_metadata: [metadata(1), metadata(3)],
      },
      source_csv_null: DATA_MIGRATION_NULL,
      id_mapping: 'deterministic-uuidv7-v1',
      relationships: await fileRecord(
        join(directory, 'indicator-relationships.json'),
        'indicator-relationships.json',
        3,
      ),
      tables,
    }),
  );
  return directory;
}

async function seedOf(source: string, indicators = SELECTION): Promise<string> {
  const output = join(source, 'seed');
  await createSeed(source, output, indicators);
  return output;
}

const SELECTION = [{ shortId: 1, fromYear: 2015 }, { shortId: 2 }];

function text(fixture: Rows): string {
  return gunzipSync(encode(fixture)).toString();
}

async function seedText(directory: string, table: string): Promise<string> {
  return gunzipSync(await readFile(join(directory, `${table}.csv.gz`))).toString();
}

describe('createSeed', () => {
  it('keeps the selected indicators in the kept areas and years, and the areas they name', async () => {
    const seed = await seedOf(await baseline());
    const rows = (table: string, ids: string[]) => ({
      header: FIXTURE[table]?.header ?? [],
      rows: (FIXTURE[table]?.rows ?? []).filter((row) => ids.includes(row[0] ?? '')),
    });

    // Kept rows keep their source text, so the seed's rows are the baseline's rows.
    expect(await seedText(seed, 'observation')).toBe(
      text(rows('observation', ['obs-1-la', 'obs-2-england'])),
    );
    expect(await seedText(seed, 'indicator')).toBe(
      text(rows('indicator', ['indicator-1', 'indicator-2'])),
    );
    expect(await seedText(seed, 'indicator_version')).toBe(
      text(rows('indicator_version', ['version-1'])),
    );
    expect(await seedText(seed, 'area')).toBe(text(rows('area', ['area-england', 'area-la'])));
    expect(await seedText(seed, 'observation_dimension')).toBe(
      text(rows('observation_dimension', ['obs-1-la'])),
    );
    expect(await seedText(seed, 'observation_note')).toBe(
      text(rows('observation_note', ['obs-2-england'])),
    );
    expect(await seedText(seed, 'area_relationship')).toBe(
      text({ header: ['parent_area_id', 'child_area_id'], rows: [['area-england', 'area-la']] }),
    );
    expect(await seedText(seed, 'data_source')).toBe(
      text(FIXTURE.data_source ?? { header: [], rows: [] }),
    );
  });

  it('writes a baseline manifest for the seed ledger id that matches its files', async () => {
    const source = await baseline();
    const seed = await seedOf(source);

    const manifest = baselineManifestSchema.parse(
      JSON.parse(await readFile(join(seed, 'manifest.json'), 'utf8')),
    );
    expect(manifest.migration_id).toBe('seed');
    expect(manifest.source.snapshot_at).toBe('2026-11-28T11:50:41.452Z');
    expect(manifest.source.profile_metadata?.map(({ indicator_id }) => indicator_id)).toEqual([1]);
    expect(
      Object.fromEntries(Object.entries(manifest.tables).map(([table, { rows }]) => [table, rows])),
    ).toMatchObject({
      indicator: 2,
      indicator_version: 1,
      observation: 2,
      observation_dimension: 1,
      observation_note: 1,
      area: 2,
      area_relationship: 1,
      area_type: 3,
      data_source: 1,
    });
    for (const { file, bytes, sha256 } of [
      ...Object.values(manifest.tables),
      manifest.relationships,
    ]) {
      expect(await fileRecord(join(seed, file), file, 0)).toMatchObject({ bytes, sha256 });
    }
    expect(JSON.parse(await readFile(join(seed, 'indicator-relationships.json'), 'utf8'))).toEqual(
      expect.objectContaining({
        indicators: [1, 2],
        indicatorTopics: [{ topicId: '019f93b8-2b47-75d0-b03a-edc56969334f', fingertipsId: 1 }],
      }),
    );
  });

  it('refuses an indicator the baseline does not have', async () => {
    await expect(seedOf(await baseline(), [{ shortId: 1 }, { shortId: 4 }])).rejects.toThrow(
      'The baseline has no indicator 4',
    );
  });

  it('refuses an indicator it would keep no observations of', async () => {
    await expect(seedOf(await baseline(), [{ shortId: 1, fromYear: 2020 }])).rejects.toThrow(
      'The seed keeps no observations of indicator 1',
    );
  });
});
