import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createRepositories } from '@fphd/db';
import { createTestDb, type TestDb } from '@fphd/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { importGeographyCoreData, readGeographyManifest } from './geography-core-data.ts';
import { sha256 } from './sha256.ts';

let database: TestDb;
let directory: string;
const cornwall = 'TR113PX,E02003915,E54000036';
const crawley = 'RH117DH,E02006581,E54000053';

beforeAll(async () => {
  database = await createTestDb({ template: 'core' });
  await database.sql`DELETE FROM postcode_area`;
  directory = await mkdtemp(join(tmpdir(), 'postcode-core-'));
  await cp(new URL('../data/geography/', import.meta.url), directory, { recursive: true });
});

afterAll(async () => {
  await database.drop();
  await rm(directory, { recursive: true, force: true });
});

async function fixture(rows: string[]) {
  const file = 'postcode.csv.gz';
  const csv = gzipSync(['postcode,msoa_code,icb_code', ...rows, ''].join('\n'));
  await writeFile(join(directory, file), csv);
  const manifest = readGeographyManifest();
  manifest.files.postcode = {
    file,
    rows: rows.length,
    bytes: csv.length,
    sha256: await sha256(join(directory, file)),
  };
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest));
  return readGeographyManifest(directory);
}

it('imports both hierarchies, skips unchanged rows and replaces obsolete mappings', async () => {
  const { areas } = createRepositories(database.db);
  const manifest = await fixture([cornwall, crawley]);
  const load = () => importGeographyCoreData(database.sql, manifest, directory);
  expect((await load()).postcode?.summary).toEqual({ inserted: 2, updated: 0, unchanged: 0 });
  for (const [postcode, codes] of [
    ['tr11 3px', ['E02003915', 'E54000036', 'E06000052', 'E12000009', 'E40000006', 'E92000001']],
    [
      'RH117DH',
      ['E02006581', 'E54000053', 'E10000032', 'E07000226', 'E12000008', 'E40000005', 'E92000001'],
    ],
  ] as const) {
    const matches = await areas.findPostcodeAreas(postcode);
    expect(matches.map(({ code }) => code).sort()).toEqual([...codes].sort());
    expect(matches.every((row) => row.code === 'E92000001' || row.displayGroup)).toBe(true);
  }
  expect((await load()).postcode?.summary).toEqual({ inserted: 0, updated: 0, unchanged: 2 });
  const changed = await fixture([cornwall.replace('E54000036', 'E54000053')]);
  expect((await importGeographyCoreData(database.sql, changed, directory)).postcode).toEqual({
    summary: { inserted: 0, updated: 1, unchanged: 0 },
    orphaned: 0,
    removed: 1,
  });
  expect(await areas.findPostcodeAreas('RH117DH')).toEqual([]);
  expect(await areas.findPostcodeAreas('TR113PX')).toContainEqual(
    expect.objectContaining({ code: 'E54000053' }),
  );
  // Each of the three imports reloads every area, relationship and neighbour too.
}, 180_000);

it('lists unresolved codes and rejects a row count mismatch', async () => {
  const manifest = await fixture(['TR113PX,E02099999,E54099999']);
  const load = () => importGeographyCoreData(database.sql, manifest, directory);
  await expect(load()).rejects.toThrow('E02099999, E54099999');
  if (!manifest.files.postcode) throw new Error('Missing fixture');
  manifest.files.postcode.rows++;
  await expect(load()).rejects.toThrow('row count failed for postcode');
});

it('refuses an empty file rather than clearing every postcode', async () => {
  await expect(fixture([])).rejects.toThrow();
});
