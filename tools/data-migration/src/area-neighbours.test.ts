import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { sha256 } from '@fphd/db-operations';
import { afterEach, describe, expect, it } from 'vitest';

import {
  AREA_NEIGHBOUR_TAG,
  areaNeighbourCsv,
  areaNeighbourId,
  exportAreaNeighbours,
  neighbourRows,
} from './area-neighbours.ts';
import { readGzipCsv } from './csv.ts';
import { DEFAULT_DATA_DIRECTORY, type PholioQuery } from './geography-files.ts';
import { TABLE_TAGS } from './tables.ts';

const GEOGRAPHY = join(DEFAULT_DATA_DIRECTORY, 'geography');
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

interface NeighbourMapping {
  AreaCode: string;
  NeighbourAreaCode: string;
  Position: number;
}

/** Answers every query with the rows given and keeps the SQL it was asked. */
function pholio(rows: readonly NeighbourMapping[]): PholioQuery & { queries: string[] } {
  const queries: string[] = [];
  const query = async <T extends object>(sql: string) => {
    queries.push(sql);
    return rows as unknown as T[];
  };
  return Object.assign(query, { queries });
}

function ranked(code: string, count: number, start = 2): NeighbourMapping[] {
  return Array.from({ length: count }, (_, index) => ({
    AreaCode: code,
    NeighbourAreaCode: `E060000${String(index + start).padStart(2, '0')}`,
    Position: index + 1,
  }));
}

async function readRows(path: string): Promise<Record<string, string>[]> {
  const rows: Record<string, string>[] = [];
  let header: string[] | undefined;
  for await (const row of readGzipCsv(path)) {
    if (header === undefined) header = row;
    else rows.push(Object.fromEntries(header.map((column, index) => [column, row[index] ?? ''])));
  }
  return rows;
}

describe('areaNeighbourId', () => {
  it('follows the natural key independently of other rows', () => {
    const first = areaNeighbourId('E06000001', 1);
    areaNeighbourId('E06000000', 1);

    expect(areaNeighbourId('E06000001', 1)).toBe(first);
    expect(areaNeighbourId('E06000001', 2)).not.toBe(first);
    expect(areaNeighbourId('E06000002', 1)).not.toBe(first);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('uses a tag no rekeyed table uses', () => {
    expect(Object.values(TABLE_TAGS)).not.toContain(AREA_NEIGHBOUR_TAG);
    expect(AREA_NEIGHBOUR_TAG).toBeGreaterThan(Math.max(...Object.values(TABLE_TAGS)));
  });

  it('gives every committed neighbour the id the file holds', async () => {
    const codes = new Map(
      (await readRows(join(GEOGRAPHY, 'area.csv.gz'))).map(({ id, code }) => [id, code]),
    );
    const neighbours = await readRows(join(GEOGRAPHY, 'area_neighbour.csv.gz'));

    expect(neighbours.length).toBeGreaterThan(0);
    for (const { id, area_id, position } of neighbours) {
      expect(areaNeighbourId(codes.get(area_id) ?? '', Number(position))).toBe(id);
    }
  });
});

describe('neighbourRows', () => {
  it('reads neighbour type 15 and returns each peer group in code and position order', async () => {
    const first = ranked('E06000001', 15, 20);
    const second = ranked('E06000002', 15, 40);
    const query = pholio([...second, ...first].reverse());

    expect(await neighbourRows(query)).toEqual(
      [...first, ...second].map(({ AreaCode, NeighbourAreaCode, Position }) => ({
        code: AreaCode,
        neighbourCode: NeighbourAreaCode,
        position: Position,
      })),
    );
    expect(query.queries).toEqual([expect.stringContaining('WHERE NeighbourTypeId = 15')]);
  });

  it('stops on an incomplete ranking instead of writing part of the export', async () => {
    await expect(neighbourRows(pholio(ranked('E06000001', 1)))).rejects.toThrow(
      '15 ranked neighbours for E06000001',
    );
  });

  it('stops on a gap in the ranking', async () => {
    const neighbours = ranked('E06000001', 15).map((neighbour) =>
      neighbour.Position === 15 ? { ...neighbour, Position: 16 } : neighbour,
    );

    await expect(neighbourRows(pholio(neighbours))).rejects.toThrow(
      '15 ranked neighbours for E06000001',
    );
  });

  it('stops on a neighbour listed twice', async () => {
    const neighbours = ranked('E06000001', 15).map((neighbour) =>
      neighbour.Position === 15 ? { ...neighbour, NeighbourAreaCode: 'E06000002' } : neighbour,
    );

    await expect(neighbourRows(pholio(neighbours))).rejects.toThrow(
      '15 ranked neighbours for E06000001',
    );
  });

  it('stops when a council is its own neighbour', async () => {
    await expect(neighbourRows(pholio(ranked('E06000001', 15, 1)))).rejects.toThrow(
      /own neighbour.*E06000001/,
    );
  });

  it('stops when Pholio holds no peer groups', async () => {
    await expect(neighbourRows(pholio([]))).rejects.toThrow(
      'No neighbour type 15 peer groups in Pholio',
    );
  });
});

describe('areaNeighbourCsv', () => {
  it('stops on a code without exactly one current area', () => {
    const areaIds = new Map([
      ['E06000001', ['a']],
      ['E06000002', ['b', 'c']],
    ]);

    expect(() =>
      areaNeighbourCsv(
        [
          { code: 'E06000001', neighbourCode: 'E06000002', position: 1 },
          { code: 'E06000001', neighbourCode: 'E06000003', position: 2 },
        ],
        areaIds,
      ),
    ).toThrow('Codes without exactly one current area: E06000002, E06000003');
  });
});

describe('exportAreaNeighbours', () => {
  /** The Pholio rows that hold the committed rankings, in reverse file order. */
  async function committedMappings(): Promise<NeighbourMapping[]> {
    const codes = new Map(
      (await readRows(join(GEOGRAPHY, 'area.csv.gz')))
        .filter(({ is_current }) => is_current === 't')
        .map(({ id, code }) => [id, code]),
    );
    return (await readRows(join(GEOGRAPHY, 'area_neighbour.csv.gz')))
      .map((row) => ({
        AreaCode: codes.get(row.area_id ?? '') ?? '',
        NeighbourAreaCode: codes.get(row.neighbour_area_id ?? '') ?? '',
        Position: Number(row.position),
      }))
      .reverse();
  }

  /** The backup part of the committed manifest's source, which the command is given. */
  async function committedSource(): Promise<string> {
    const manifest = JSON.parse(await readFile(join(GEOGRAPHY, 'manifest.json'), 'utf8'));
    const source: string = manifest.files.area_neighbour.source;
    return source.slice(0, source.indexOf(', L_AreaCodeNeighbourMapping'));
  }

  /** A data directory holding copies of the named committed geography files. */
  async function geographyCopy(files: readonly string[]): Promise<string> {
    const dataDirectory = await mkdtemp(join(tmpdir(), 'area-neighbours-'));
    directories.push(dataDirectory);
    await mkdir(join(dataDirectory, 'geography'));
    for (const file of files) {
      await copyFile(join(GEOGRAPHY, file), join(dataDirectory, 'geography', file));
    }
    return dataDirectory;
  }

  it('leaves the committed file and manifest byte-identical when the rows are unchanged', async () => {
    const dataDirectory = await geographyCopy([
      'area.csv.gz',
      'area_neighbour.csv.gz',
      'manifest.json',
    ]);

    const entry = await exportAreaNeighbours(
      dataDirectory,
      pholio(await committedMappings()),
      await committedSource(),
    );

    for (const file of ['area_neighbour.csv.gz', 'manifest.json']) {
      expect(await readFile(join(dataDirectory, 'geography', file))).toEqual(
        await readFile(join(GEOGRAPHY, file)),
      );
    }
    expect(entry).toMatchObject({ written: false, areas: 151, rows: 2265 });
  });

  it('writes the committed rows from the same rankings and records them in the manifest', async () => {
    const dataDirectory = await geographyCopy(['area.csv.gz', 'manifest.json']);
    const geography = join(dataDirectory, 'geography');
    const query = pholio(await committedMappings());
    const source = await committedSource();

    const entry = await exportAreaNeighbours(dataDirectory, query, source);
    const written = await readFile(join(geography, 'area_neighbour.csv.gz'));
    const committed = await readFile(join(GEOGRAPHY, 'area_neighbour.csv.gz'));
    const before = JSON.parse(await readFile(join(GEOGRAPHY, 'manifest.json'), 'utf8'));
    const manifest = await readFile(join(geography, 'manifest.json'));
    const after = JSON.parse(manifest.toString('utf8'));

    expect(gunzipSync(written).toString()).toBe(gunzipSync(committed).toString());
    expect(entry).toMatchObject({
      written: true,
      areas: 151,
      rows: before.files.area_neighbour.rows,
    });
    expect(after.files.area_neighbour).toEqual({
      ...before.files.area_neighbour,
      bytes: written.length,
      sha256: await sha256(join(geography, 'area_neighbour.csv.gz')),
    });
    expect({ ...after.files, area_neighbour: undefined }).toEqual({
      ...before.files,
      area_neighbour: undefined,
    });

    expect(await exportAreaNeighbours(dataDirectory, query, source)).toMatchObject({
      written: false,
    });
    expect(await readFile(join(geography, 'area_neighbour.csv.gz'))).toEqual(written);
    expect(await readFile(join(geography, 'manifest.json'))).toEqual(manifest);
  });
});
