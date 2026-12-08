import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

import { sha256 } from '@fphd/db-operations';

import { readGzipCsv } from './csv.ts';
import { connectToPholio, queryPholio } from './pholio/source.ts';

/** The core data directory of `@fphd/db-operations`, which holds the geography catalog. */
export const DEFAULT_DATA_DIRECTORY = fileURLToPath(
  new URL('../../../packages/db-operations/data/', import.meta.url),
);

/** Runs one Pholio query and returns its rows. */
export type PholioQuery = <T extends object>(query: string) => Promise<T[]>;

/**
 * Connects to the restored Pholio backup, checks it is the database named, and runs the read.
 * The digest names the backup in each file's manifest source, as `export-core-reference-data`
 * records it.
 */
export async function readPholio<T>(
  options: { connectionString: string; expectedDatabase: string; backupSha256: string },
  read: (query: PholioQuery, source: string) => Promise<T>,
): Promise<T> {
  if (!/^[a-f0-9]{64}$/.test(options.backupSha256))
    throw new Error('Expected a lowercase SHA-256 digest for --backup-sha256');
  const pool = await connectToPholio(options.connectionString);
  try {
    const [identity] = await queryPholio<{ name: string }>(pool, 'SELECT DB_NAME() AS name');
    if (identity?.name !== options.expectedDatabase)
      throw new Error(`Connected to ${identity?.name}; expected ${options.expectedDatabase}`);
    return await read(
      (query) => queryPholio(pool, query),
      `Pholio ${options.expectedDatabase}, backup sha256 ${options.backupSha256}`,
    );
  } finally {
    await pool.close();
  }
}

/**
 * Writes the file through a temporary file beside it and renames it into place, so an interrupted
 * run leaves the previous file or none, never part of one.
 */
async function replaceFile(path: string, data: string | Uint8Array): Promise<void> {
  await writeFile(`${path}.tmp`, data);
  await rename(`${path}.tmp`, path);
}

/** Every value quoted and each row ended by a newline, as the committed geography files are. */
export function encodeQuotedCsv(rows: readonly (readonly (string | number)[])[]): string {
  return rows
    .map((row) => `${row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')}\n`)
    .join('');
}

/** The ids of the current areas in the committed area catalog, by area code. */
export async function currentAreaIds(geographyDirectory: string): Promise<Map<string, string[]>> {
  const ids = new Map<string, string[]>();
  let header: string[] | undefined;
  for await (const row of readGzipCsv(join(geographyDirectory, 'area.csv.gz'))) {
    if (header === undefined) {
      header = row;
      continue;
    }
    const record = Object.fromEntries(header.map((column, index) => [column, row[index]]));
    if (record.is_current !== 't' || record.code === undefined || record.id === undefined) continue;
    ids.set(record.code, [...(ids.get(record.code) ?? []), record.id]);
  }
  return ids;
}

/** Stops on any code that doesn't name exactly one current area. */
export function assertOneCurrentArea(
  codes: Iterable<string>,
  areaIds: ReadonlyMap<string, readonly string[]>,
): void {
  const missing = [...new Set(codes)].filter((code) => areaIds.get(code)?.length !== 1).sort();
  if (missing.length > 0) {
    throw new Error(`Codes without exactly one current area: ${missing.join(', ')}`);
  }
}

export interface GeographyFileEntry {
  file: string;
  source: string;
  rows: number;
  bytes: number;
  sha256: string;
}

async function readGzipText(path: string): Promise<string | undefined> {
  try {
    return gunzipSync(await readFile(path)).toString('utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Writes `<table>.csv.gz` into the geography directory and records its row count, size and
 * digest in `manifest.json`. When the file already holds exactly these rows, it is left as it is,
 * so a refresh of unchanged data writes nothing whatever zlib build compresses it. The manifest is
 * written only when the file's entry changes.
 */
export async function writeGeographyFile(
  geographyDirectory: string,
  table: string,
  source: string,
  csv: string,
  rows: number,
): Promise<GeographyFileEntry & { written: boolean }> {
  const file = `${table}.csv.gz`;
  const path = join(geographyDirectory, file);
  const written = (await readGzipText(path)) !== csv;
  if (written) {
    await replaceFile(path, gzipSync(csv, { level: 9 }));
  }
  const entry = { file, source, rows, bytes: (await stat(path)).size, sha256: await sha256(path) };
  const manifestPath = join(geographyDirectory, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (JSON.stringify(manifest.files?.[table]) !== JSON.stringify(entry)) {
    const updated = { ...manifest, files: { ...manifest.files, [table]: entry } };
    await replaceFile(manifestPath, `${JSON.stringify(updated, null, 2)}\n`);
  }
  return { ...entry, written };
}
