import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  type BaselineManifest,
  baselineManifestSchema,
  DATA_MIGRATION_REFERENCE_TABLES,
  parseDataMigrationRelationships,
} from '@fphd/db-operations/data-migration-contract';

import { filterGzipCsv, readGzipCsv } from './csv.ts';
import { fileRecord } from './files.ts';
import { writePreparedDirectory } from './prepared-directory.ts';
import {
  isSeedArea,
  isSeedPeriod,
  SEED_INDICATORS,
  type SeedIndicator,
  seedRelationships,
  seedSource,
} from './seed-selection.ts';
import { TABLES } from './tables.ts';
import { verifyPackageFiles } from './verify.ts';

/** The ledger id a seed is applied under, the same for every seed. */
const SEED_MIGRATION_ID = 'seed';

const RELATIONSHIPS_FILE = 'indicator-relationships.json';

// Reference lists stay whole: the importer reads them as complete lists, and stores none of their
// rows except the data sources'. The seed cuts areas down like observations, so they are not copied
// whole.
const WHOLE_TABLES = new Set(
  [...DATA_MIGRATION_REFERENCE_TABLES, 'data_source'].filter(
    (table) => table !== 'area' && table !== 'area_relationship',
  ),
);

// The tables cut to the seed's indicators by their indicator column.
const INDICATOR_TABLES: Record<string, string> = {
  indicator: 'id',
  indicator_version: 'indicator_id',
  upload_batch: 'indicator_id',
  indicator_grouping: 'indicator_id',
};

/** Reads a package file's rows as records keyed by column name. */
async function readRecords(path: string): Promise<Record<string, string>[]> {
  const records: Record<string, string>[] = [];
  let header: string[] | undefined;
  for await (const row of readGzipCsv(path)) {
    if (header === undefined) header = row;
    else records.push(Object.fromEntries(header.map((name, index) => [name, row[index] ?? ''])));
  }
  return records;
}

function column(header: readonly string[], name: string): number {
  const index = header.indexOf(name);
  if (index === -1) throw new Error(`Package file has no ${name} column`);
  return index;
}

/**
 * Cuts a prepared baseline down to the seed: the seed's indicators, their observations in the
 * seed's areas and years, and the areas those observations name. The output is itself a
 * baseline package, which `db seed-dummy-data` applies with the data migration's importer.
 */
export async function createSeed(
  directory: string,
  outputDirectory: string,
  indicators: readonly SeedIndicator[] = SEED_INDICATORS,
): Promise<void> {
  const manifest = baselineManifestSchema.parse(
    JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')),
  );
  await verifyPackageFiles(directory, manifest);

  const byShortId = new Map(indicators.map((indicator) => [indicator.shortId, indicator]));
  const indicatorIds = new Map<string, SeedIndicator>();
  for (const row of await readRecords(join(directory, 'indicator.csv.gz'))) {
    const indicator = byShortId.get(Number(row.short_id));
    if (indicator && row.id) indicatorIds.set(row.id, indicator);
  }
  const found = new Set([...indicatorIds.values()].map(({ shortId }) => shortId));
  const missing = indicators.filter(({ shortId }) => !found.has(shortId));
  if (missing.length > 0) {
    throw new Error(
      `The baseline has no indicator ${missing.map(({ shortId }) => shortId).join(', ')}`,
    );
  }

  const displayGroups = new Map(
    (await readRecords(join(directory, 'area_type.csv.gz'))).map((row) => [
      row.id ?? '',
      row.display_group || null,
    ]),
  );
  const seedAreas = new Set(
    (await readRecords(join(directory, 'area.csv.gz')))
      .filter((row) =>
        isSeedArea(
          { code: row.code ?? '', isCurrent: row.is_current === 't' },
          displayGroups.get(row.area_type_id ?? '') ?? null,
        ),
      )
      .map((row) => row.id ?? ''),
  );

  const relationships = seedRelationships(
    parseDataMigrationRelationships(
      JSON.parse(await readFile(join(directory, manifest.relationships.file), 'utf8')),
    ),
    indicators.map(({ shortId }) => shortId),
  );

  await writePreparedDirectory(outputDirectory, async (staged) => {
    const source = (table: string) => join(directory, `${table}.csv.gz`);
    const target = (table: string) => join(staged, `${table}.csv.gz`);
    const rows: Record<string, number> = {};

    for (const table of WHOLE_TABLES) {
      await copyFile(source(table), target(table));
      rows[table] = manifest.tables[table]?.rows ?? 0;
    }
    for (const [table, name] of Object.entries(INDICATOR_TABLES)) {
      rows[table] = await filterGzipCsv(source(table), target(table), (row, header) =>
        indicatorIds.has(row[column(header, name)] ?? ''),
      );
    }

    const observations = new Set<string>();
    const areas = new Set<string>();
    const observed = new Set<number>();
    rows.observation = await filterGzipCsv(
      source('observation'),
      target('observation'),
      (row, header) => {
        const indicator = indicatorIds.get(row[column(header, 'indicator_id')] ?? '');
        const area = row[column(header, 'area_id')] ?? '';
        if (
          indicator === undefined ||
          !seedAreas.has(area) ||
          !isSeedPeriod(indicator, row[column(header, 'from_date')] ?? '')
        )
          return false;
        observations.add(row[column(header, 'id')] ?? '');
        areas.add(area);
        observed.add(indicator.shortId);
        return true;
      },
    );
    const unobserved = indicators.filter(({ shortId }) => !observed.has(shortId));
    if (unobserved.length > 0) {
      throw new Error(
        `The seed keeps no observations of indicator ${unobserved.map(({ shortId }) => shortId).join(', ')}`,
      );
    }
    for (const table of ['observation_dimension', 'observation_note']) {
      rows[table] = await filterGzipCsv(source(table), target(table), (row, header) =>
        observations.has(row[column(header, 'observation_id')] ?? ''),
      );
    }
    rows.area = await filterGzipCsv(source('area'), target('area'), (row, header) =>
      areas.has(row[column(header, 'id')] ?? ''),
    );
    rows.area_relationship = await filterGzipCsv(
      source('area_relationship'),
      target('area_relationship'),
      (row, header) =>
        areas.has(row[column(header, 'parent_area_id')] ?? '') &&
        areas.has(row[column(header, 'child_area_id')] ?? ''),
    );

    const relationshipsPath = join(staged, RELATIONSHIPS_FILE);
    await writeFile(relationshipsPath, `${JSON.stringify(relationships, null, 2)}\n`);
    const tables: BaselineManifest['tables'] = {};
    for (const table of TABLES) {
      tables[table] = await fileRecord(target(table), `${table}.csv.gz`, rows[table] ?? 0);
    }
    const seed = baselineManifestSchema.parse({
      ...manifest,
      migration_id: SEED_MIGRATION_ID,
      source: seedSource(
        manifest.source,
        indicators.map(({ shortId }) => shortId),
      ),
      relationships: await fileRecord(
        relationshipsPath,
        RELATIONSHIPS_FILE,
        relationships.indicators.length,
      ),
      tables,
    });
    await writeFile(join(staged, 'manifest.json'), `${JSON.stringify(seed, null, 2)}\n`);
    await verifyPackageFiles(staged, seed);
  });
}
