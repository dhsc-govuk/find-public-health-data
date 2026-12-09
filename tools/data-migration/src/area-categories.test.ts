import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { sha256 } from '@fphd/db-operations';
import { afterEach, describe, expect, it } from 'vitest';

import {
  areaCategoryCsv,
  categoryRows,
  type DimensionTypes,
  type DimensionValues,
  exportAreaCategories,
} from './area-categories.ts';
import { readGzipCsv } from './csv.ts';
import { DEFAULT_DATA_DIRECTORY, type PholioQuery } from './geography-files.ts';

const GEOGRAPHY = join(DEFAULT_DATA_DIRECTORY, 'geography');
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'area-categories-'));
  directories.push(directory);
  return directory;
}

async function catalogs(): Promise<{ types: DimensionTypes; values: DimensionValues }> {
  const read = async (file: string) =>
    JSON.parse(await readFile(join(DEFAULT_DATA_DIRECTORY, file), 'utf8'));
  return { types: await read('dimension-types.json'), values: await read('dimension-values.json') };
}

interface CategorisedArea {
  AreaCode: string;
  ChildAreaTypeID: number;
  CategoryTypeID: number;
  CategoryID: number;
}

/** Answers every query with the rows given and keeps the SQL it was asked. */
function pholio(rows: readonly CategorisedArea[]): PholioQuery & { queries: string[] } {
  const queries: string[] = [];
  const query = async <T extends object>(sql: string) => {
    queries.push(sql);
    return rows as unknown as T[];
  };
  return Object.assign(query, { queries });
}

function categorised(
  AreaCode: string,
  ChildAreaTypeID: number,
  CategoryTypeID: number,
  CategoryID: number,
): CategorisedArea {
  return { AreaCode, ChildAreaTypeID, CategoryTypeID, CategoryID };
}

const ALL_FOUR = [
  categorised('E10000032', 502, 170, 9),
  categorised('E06000052', 502, 160, 5),
  categorised('E06000052', 501, 173, 6),
  categorised('E06000052', 501, 163, 5),
];

const CATEGORY_TYPES = {
  'County & UA deprivation deciles in England (IMD2025, 4/23 geography)': [502, 170],
  'County & UA deprivation deciles in England (IMD2019, 4/23 geography)': [502, 160],
  'District & UA deprivation deciles in England (IMD2025, 4/23 geography)': [501, 173],
  'District & UA deprivation deciles in England (IMD2019, 4/23 geography)': [501, 163],
} as const;

describe('categoryRows', () => {
  it('resolves each scheme and tier by dimension type and decile code', async () => {
    const { types, values } = await catalogs();

    const query = pholio(ALL_FOUR);

    const rows = await categoryRows(query, types, values);

    const typeNames = new Map(types.map(({ id, name }) => [id, name]));
    const resolved = rows.map(({ areaCode, dimensionValueId }) => {
      const value = values.find(({ id }) => id === dimensionValueId);
      return [areaCode, typeNames.get(value?.dimensionTypeId ?? ''), value?.code];
    });
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map(({ dimensionValueId }) => dimensionValueId)).size).toBe(4);
    expect(resolved).toContainEqual([
      'E10000032',
      'County & UA deprivation deciles in England (IMD2025, 4/23 geography)',
      '9',
    ]);
    expect(resolved).toContainEqual([
      'E06000052',
      'District & UA deprivation deciles in England (IMD2019, 4/23 geography)',
      '5',
    ]);
    expect(rows.map(({ areaCode }) => areaCode)).toEqual([
      'E06000052',
      'E06000052',
      'E06000052',
      'E10000032',
    ]);
    expect(query.queries).toEqual([expect.stringContaining('WHERE ParentAreaTypeID = 15 AND')]);
  });

  it('stops instead of writing part of the export when a category has no areas', async () => {
    const { types, values } = await catalogs();

    await expect(categoryRows(pholio(ALL_FOUR.slice(1)), types, values)).rejects.toThrow(
      'No area categories in Pholio for County & UA deprivation deciles in England (IMD2025',
    );
  });

  it('stops when an area is categorised twice in one category type', async () => {
    const { types, values } = await catalogs();
    const rows = [...ALL_FOUR, categorised('E10000032', 502, 170, 8)];

    await expect(categoryRows(pholio(rows), types, values)).rejects.toThrow(
      'Areas categorised more than once for County & UA deprivation deciles in England (IMD2025, 4/23 geography): E10000032',
    );
  });

  it.each([0, 11, 9.5])('rejects the decile %j', async (decile) => {
    const { types, values } = await catalogs();
    const rows = [categorised('E10000032', 502, 170, decile), ...ALL_FOUR.slice(1)];

    await expect(categoryRows(pholio(rows), types, values)).rejects.toThrow(
      `Invalid decile for E10000032: ${decile}`,
    );
  });

  it('stops when a deprivation dimension type is missing from the catalog', async () => {
    const { types, values } = await catalogs();

    await expect(
      categoryRows(
        pholio(ALL_FOUR),
        types.filter(({ name }) => !name.startsWith('County & UA')),
        values,
      ),
    ).rejects.toThrow('Expected one dimension type for County & UA');
  });
});

describe('areaCategoryCsv', () => {
  it('stops on a code without exactly one current area', () => {
    expect(() =>
      areaCategoryCsv([{ areaCode: 'E10000032', dimensionValueId: 'v' }], new Map()),
    ).toThrow('Codes without exactly one current area: E10000032');
  });
});

describe('exportAreaCategories', () => {
  /** The Pholio rows that hold the committed memberships, in reverse file order. */
  async function committedRows(): Promise<CategorisedArea[]> {
    const { types, values } = await catalogs();
    const typeNames = new Map(types.map(({ id, name }) => [id, name]));
    const valuesById = new Map(values.map((value) => [value.id, value]));
    const rows: CategorisedArea[] = [];
    let header: string[] | undefined;
    for await (const row of readGzipCsv(join(GEOGRAPHY, 'area_category.csv.gz'))) {
      if (header === undefined) {
        header = row;
        continue;
      }
      const [areaCode = '', dimensionValueId = ''] = row;
      const value = valuesById.get(dimensionValueId);
      const name = typeNames.get(value?.dimensionTypeId ?? '') as keyof typeof CATEGORY_TYPES;
      const [areaType, categoryType] = CATEGORY_TYPES[name];
      rows.unshift(categorised(areaCode, areaType, categoryType, Number(value?.code)));
    }
    return rows;
  }

  /** The backup part of the committed manifest's source, which the command is given. */
  async function committedSource(): Promise<string> {
    const manifest = JSON.parse(await readFile(join(GEOGRAPHY, 'manifest.json'), 'utf8'));
    const source: string = manifest.files.area_category.source;
    return source.slice(0, source.indexOf(', L_CategorisedAreas'));
  }

  /** A data directory holding the dimension catalogs and copies of the named geography files. */
  async function geographyCopy(files: readonly string[]): Promise<string> {
    const dataDirectory = await temporaryDirectory();
    await mkdir(join(dataDirectory, 'geography'));
    for (const file of ['dimension-types.json', 'dimension-values.json']) {
      await copyFile(join(DEFAULT_DATA_DIRECTORY, file), join(dataDirectory, file));
    }
    for (const file of files) {
      await copyFile(join(GEOGRAPHY, file), join(dataDirectory, 'geography', file));
    }
    return dataDirectory;
  }

  it('leaves the committed file and manifest byte-identical when the rows are unchanged', async () => {
    const dataDirectory = await geographyCopy([
      'area.csv.gz',
      'area_category.csv.gz',
      'manifest.json',
    ]);

    const entry = await exportAreaCategories(
      dataDirectory,
      pholio(await committedRows()),
      await committedSource(),
    );

    for (const file of ['area_category.csv.gz', 'manifest.json']) {
      expect(await readFile(join(dataDirectory, 'geography', file))).toEqual(
        await readFile(join(GEOGRAPHY, file)),
      );
    }
    expect(entry).toMatchObject({ written: false, rows: 898 });
  });

  it('writes the committed rows from the same memberships and records them in the manifest', async () => {
    const dataDirectory = await geographyCopy(['area.csv.gz', 'manifest.json']);
    const geography = join(dataDirectory, 'geography');
    const query = pholio(await committedRows());
    const source = await committedSource();

    const entry = await exportAreaCategories(dataDirectory, query, source);
    const written = await readFile(join(geography, 'area_category.csv.gz'));
    const committed = await readFile(join(GEOGRAPHY, 'area_category.csv.gz'));
    const before = JSON.parse(await readFile(join(GEOGRAPHY, 'manifest.json'), 'utf8'));
    const manifest = await readFile(join(geography, 'manifest.json'));
    const after = JSON.parse(manifest.toString('utf8'));

    expect(gunzipSync(written).toString()).toBe(gunzipSync(committed).toString());
    expect(entry).toMatchObject({ written: true, rows: before.files.area_category.rows });
    expect(after.files.area_category).toEqual({
      ...before.files.area_category,
      bytes: written.length,
      sha256: await sha256(join(geography, 'area_category.csv.gz')),
    });
    expect({ ...after.files, area_category: undefined }).toEqual({
      ...before.files,
      area_category: undefined,
    });

    expect(await exportAreaCategories(dataDirectory, query, source)).toMatchObject({
      written: false,
    });
    expect(await readFile(join(geography, 'area_category.csv.gz'))).toEqual(written);
    expect(await readFile(join(geography, 'manifest.json'))).toEqual(manifest);
  });
});
