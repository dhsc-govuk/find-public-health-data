import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { sha256 } from '@fphd/db-operations';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { exportPostcodes } from './postcodes.ts';

let directory: string;
let csv: string;
let manifest: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'onspd-'));
  csv = join(directory, 'directory.csv');
  await mkdir(join(directory, 'geography'));
  manifest = join(directory, 'geography', 'manifest.json');
  await writeFile(manifest, JSON.stringify({ files: { area: { rows: 1 } } }));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it.each(['icb24cd', 'ICB26CD'])(
  'exports live English postcodes from %s deterministically',
  async (icb) => {
    await writeFile(
      csv,
      [
        `\uFEFFpcds,ctry25cd,doterm,msoa21cd,${icb},extra`,
        '"tr11  3px",E92000001,,E02003915,E54000036,"a,b"',
        'RH11 7DH,E92000001,,E02006581,E54000053,',
        'CF10 1AA,W92000004,,,,',
        'TR11 3PX,E92000001,202601,,,',
        'SW1A 1AA,E92000001,,,,',
      ].join('\r\n'),
    );
    const build = () => exportPostcodes(directory, csv, 'November 2026');
    const path = join(directory, 'geography', 'postcode.csv.gz');
    const { entry: result, withoutAreas } = await build();
    const { written, ...entry } = result;
    expect(withoutAreas).toBe(1);
    expect(written).toBe(true);
    const bytes = await readFile(path);
    expect(gunzipSync(bytes).toString()).toBe(
      '"postcode","msoa_code","icb_code"\n"RH117DH","E02006581","E54000053"\n"TR113PX","E02003915","E54000036"\n',
    );
    expect(entry).toEqual({
      file: 'postcode.csv.gz',
      rows: 2,
      bytes: bytes.length,
      sha256: await sha256(path),
      source: `ONSPD November 2026, source sha256 ${await sha256(csv)}`,
    });
    expect(JSON.parse(await readFile(manifest, 'utf8')).files).toEqual({
      area: { rows: 1 },
      postcode: entry,
    });
    expect(await build()).toEqual({ entry: { ...entry, written: false }, withoutAreas: 1 });
  },
);

it.each(['other', 'icb25cd,icb26cd'])(
  'rejects missing or ambiguous ICB headers',
  async (header) => {
    await writeFile(csv, `pcds,ctry,doterm,msoa21cd,${header}\n`);
    await expect(exportPostcodes(directory, csv, 'test')).rejects.toThrow(
      'Expected one ONSPD column',
    );
  },
);

it('maps the recoded boards to the codes our catalogue holds', async () => {
  await writeFile(
    csv,
    [
      'pcds,ctry25cd,doterm,msoa21cd,icb23cd',
      'GU1 1AA,E92000001,,E02006358,E54000063',
      'RH11 7DH,E92000001,,E02006581,E54000064',
    ].join('\n'),
  );
  await exportPostcodes(directory, csv, 'February 2026');
  const file = gunzipSync(await readFile(join(directory, 'geography', 'postcode.csv.gz')));
  expect(file.toString()).toContain('"GU11AA","E02006358","E54000052"');
  expect(file.toString()).toContain('"RH117DH","E02006581","E54000053"');
});

it('rejects a live postcode with only one of its two areas', async () => {
  await writeFile(csv, 'pcds,ctry25cd,doterm,msoa21cd,icb23cd\nRH11 7DH,E92000001,,E02006581,\n');
  await expect(exportPostcodes(directory, csv, 'test')).rejects.toThrow('missing or malformed');
});
