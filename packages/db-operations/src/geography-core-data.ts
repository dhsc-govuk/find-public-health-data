import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { z } from '@fphd/config';
import { schema } from '@fphd/db';
import { getTableColumns } from 'drizzle-orm';
import { toSnakeCase } from 'drizzle-orm/casing';
import type postgres from 'postgres';

import { copyInto, quoteIdentifiers } from './data-migration-copy.ts';
import { validateMigrationHeader } from './data-migration-header.ts';
import { GEOGRAPHY_CORE_TABLES } from './seed-tables.ts';
import { readCsvHeader } from './seeding.ts';
import type { UpsertSummary } from './topic-import.ts';

const defaultDirectory = fileURLToPath(new URL('../data/geography/', import.meta.url));
const fileSchema = z.object({
  file: z.string(),
  rows: z.int().nonnegative(),
  bytes: z.int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const manifestSchema = z.object({
  files: z.object({
    area: fileSchema,
    area_relationship: fileSchema,
    area_neighbour: fileSchema,
    area_category: fileSchema,
    // The import deletes postcodes the file lacks, so an empty one would clear them all.
    postcode: fileSchema.extend({ rows: z.int().positive() }).optional(),
  }),
});
const GEOGRAPHY_FILES = GEOGRAPHY_CORE_TABLES;
type GeographyTable = (typeof GEOGRAPHY_FILES)[number];
type GeographyIdTable = Exclude<GeographyTable, 'area_category'>;
export type GeographyManifest = z.infer<typeof manifestSchema>;
interface ImportResult {
  summary: UpsertSummary;
  /** Rows the core file lacks: `orphaned` were left in place, `removed` were deleted. */
  orphaned: number;
  removed: number;
}
export type GeographyCoreDataImport = Record<GeographyTable, ImportResult> & {
  postcode?: ImportResult;
};

export function readGeographyManifest(directory = defaultDirectory): GeographyManifest {
  const manifest = manifestSchema.parse(
    JSON.parse(readFileSync(`${directory}/manifest.json`, 'utf8')),
  );
  for (const table of [...GEOGRAPHY_FILES, 'postcode'] as const) {
    const file = manifest.files[table];
    if (!file) continue;
    if (file.file !== `${table}.csv.gz`)
      throw new Error(`Unexpected core geography file for ${table}`);
    const bytes = readFileSync(`${directory}/${file.file}`);
    if (
      bytes.length !== file.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== file.sha256
    ) {
      throw new Error(`Core geography integrity check failed for ${table}`);
    }
  }
  return manifest;
}

async function stageGeography(
  tx: postgres.TransactionSql,
  manifest: GeographyManifest,
  directory = defaultDirectory,
): Promise<void> {
  for (const table of GEOGRAPHY_FILES) {
    const file = manifest.files[table];
    const path = `${directory}/${file.file}`;
    if (table === 'area_category') {
      const columns = await readCsvHeader(path);
      if (columns.join(',') !== 'area_code,dimension_value_id')
        throw new Error('Unexpected core area_category CSV columns');
      await tx`CREATE TEMP TABLE core_source_area_category (
        area_code text NOT NULL,
        dimension_value_id uuid NOT NULL,
        PRIMARY KEY (area_code, dimension_value_id)
      ) ON COMMIT DROP`;
      await copyInto(
        tx,
        'core_source_area_category',
        columns,
        path,
        'staging core area_category',
        { table, phase: 'upsert' },
        () => {},
      );
      const [loaded] = await tx<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM core_source_area_category`;
      if (loaded?.count !== file.rows)
        throw new Error('Core geography row count failed for area_category');
      continue;
    }
    const { rawHeader } = await validateMigrationHeader(tx, table, path);
    const stage = `core_source_${table}`;
    await tx.unsafe(
      `CREATE TEMP TABLE "${stage}" (LIKE "${table}" INCLUDING DEFAULTS) ON COMMIT DROP`,
    );
    await copyInto(
      tx,
      stage,
      rawHeader,
      path,
      `staging core ${table}`,
      { table, phase: 'upsert' },
      () => {},
    );
    const [loaded] = await tx.unsafe<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM "${stage}"`,
    );
    if (loaded?.count !== file.rows)
      throw new Error(`Core geography row count failed for ${table}`);
    await tx.unsafe(`ALTER TABLE "${stage}" ADD PRIMARY KEY (id)`);
  }
  await tx`CREATE UNIQUE INDEX ON core_source_area (code, area_type_id)`;
  await tx`CREATE UNIQUE INDEX ON core_source_area_relationship (parent_area_id, child_area_id)`;
  await tx`CREATE UNIQUE INDEX ON core_source_area_neighbour (area_id, scheme, position)`;
  await tx`ANALYZE core_source_area, core_source_area_relationship, core_source_area_neighbour`;
  const ambiguous = await tx<{ code: string }[]>`
    SELECT a.code FROM area a JOIN core_source_area source
      ON source.code = a.code AND source.area_type_id = a.area_type_id
    GROUP BY a.code, a.area_type_id HAVING count(*) > 1 ORDER BY a.code LIMIT 20
  `;
  if (ambiguous.length > 0) {
    throw new Error(
      `Core geography matches multiple area versions: ${ambiguous.map(({ code }) => code).join(', ')}`,
    );
  }
}

const DEFINITIONS = {
  area: schema.area,
  area_relationship: schema.areaRelationship,
  area_neighbour: schema.areaNeighbour,
};
const MATCHING: Record<GeographyIdTable, string> = {
  area: 'existing.code = source.code AND existing.area_type_id = source.area_type_id',
  area_relationship:
    'existing.parent_area_id = source.parent_area_id AND existing.child_area_id = source.child_area_id',
  area_neighbour:
    'existing.area_id = source.area_id AND existing.scheme = source.scheme AND existing.position = source.position',
};

async function upsertGeography(
  tx: postgres.TransactionSql,
  table: GeographyIdTable,
  expected: number,
): Promise<GeographyCoreDataImport['area']> {
  const fields = Object.keys(getTableColumns(DEFINITIONS[table]));
  const columns = fields.map(toSnakeCase);
  const matching = MATCHING[table];
  const dataColumns = columns.filter((column) => column !== 'id');
  const qualified = (alias: string) =>
    dataColumns.map((column) => `${alias}."${column}"`).join(', ');
  const assignments = dataColumns.map((column) => `"${column}" = excluded."${column}"`).join(', ');
  const old = qualified(`"${table}"`);
  const incoming = qualified('excluded');
  const existingFields = qualified('existing');
  const sourceFields = qualified('source');
  const selected = columns
    .map((column) => (column === 'id' ? 'coalesce(existing.id, source.id)' : `source."${column}"`))
    .join(', ');
  const [changed] = await tx.unsafe<{ inserted: number; updated: number }[]>(
    `
    WITH changed AS (
      INSERT INTO "${table}" (${quoteIdentifiers(columns)})
      SELECT ${selected} FROM core_source_${table} source
      LEFT JOIN "${table}" existing ON ${matching}
      WHERE existing.id IS NULL OR (${existingFields}) IS DISTINCT FROM (${sourceFields})
      ON CONFLICT (id) DO UPDATE SET ${assignments}
      WHERE (${old}) IS DISTINCT FROM (${incoming})
      RETURNING xmax = 0 AS was_insert
    )
    SELECT count(*) FILTER (WHERE was_insert)::int AS inserted,
      count(*) FILTER (WHERE NOT was_insert)::int AS updated FROM changed
  `,
  );
  if (!changed) throw new Error(`No core geography result for ${table}`);
  const [orphaned] = await tx.unsafe<{ count: number }[]>(`
    SELECT count(*)::int AS count FROM "${table}" existing
    WHERE NOT EXISTS (SELECT 1 FROM core_source_${table} source WHERE ${matching})
  `);
  const absent = orphaned?.count ?? 0;
  const deletes = table === 'area_neighbour';
  if (deletes) {
    await tx.unsafe(`
      DELETE FROM area_neighbour existing
      WHERE NOT EXISTS (SELECT 1 FROM core_source_area_neighbour source WHERE ${matching})
    `);
  }
  return {
    summary: { ...changed, unchanged: expected - changed.inserted - changed.updated },
    orphaned: deletes ? 0 : absent,
    removed: deletes ? absent : 0,
  };
}

async function importAreaCategories(
  tx: postgres.TransactionSql,
  expected: number,
): Promise<GeographyCoreDataImport['area_category']> {
  const invalid = await tx<{ area_code: string }[]>`
    SELECT source.area_code FROM core_source_area_category source
    LEFT JOIN area a ON a.code = source.area_code AND a.is_current
    LEFT JOIN dimension_value dv ON dv.id = source.dimension_value_id
    GROUP BY source.area_code, source.dimension_value_id
    HAVING count(a.id) <> 1 OR count(dv.id) <> 1
    ORDER BY source.area_code LIMIT 20
  `;
  if (invalid.length)
    throw new Error(
      `Core geography categories require exactly one current area and dimension value: ${invalid.map(({ area_code }) => area_code).join(', ')}`,
    );
  await tx`CREATE TEMP TABLE core_area_category ON COMMIT DROP AS
    SELECT a.id AS area_id, source.dimension_value_id FROM core_source_area_category source
    JOIN area a ON a.code = source.area_code AND a.is_current`;
  await tx`ALTER TABLE core_area_category ADD PRIMARY KEY (area_id, dimension_value_id)`;
  const inserted = await tx`
    INSERT INTO area_category SELECT * FROM core_area_category
    ON CONFLICT DO NOTHING RETURNING area_id
  `;
  const removed = await tx`
    DELETE FROM area_category existing WHERE NOT EXISTS (
      SELECT 1 FROM core_area_category source
      WHERE source.area_id = existing.area_id AND source.dimension_value_id = existing.dimension_value_id
    ) RETURNING area_id
  `;
  return {
    summary: { inserted: inserted.length, updated: 0, unchanged: expected - inserted.length },
    orphaned: 0,
    removed: removed.length,
  };
}

async function importPostcodes(
  tx: postgres.TransactionSql,
  path: string,
  expected: number,
): Promise<ImportResult> {
  const columns = await readCsvHeader(path);
  if (columns.join(',') !== 'postcode,msoa_code,icb_code')
    throw new Error('Unexpected core postcode CSV columns');
  await tx`CREATE TEMP TABLE core_source_postcode (
    postcode text PRIMARY KEY, msoa_code text NOT NULL, icb_code text NOT NULL
  ) ON COMMIT DROP`;
  await copyInto(
    tx,
    'core_source_postcode',
    columns,
    path,
    'staging core postcode',
    { table: 'postcode', phase: 'upsert' },
    () => {},
  );
  const [loaded] = await tx<
    { count: number }[]
  >`SELECT count(*)::int AS count FROM core_source_postcode`;
  if (loaded?.count !== expected) throw new Error('Core geography row count failed for postcode');
  await tx`ANALYZE core_source_postcode`;

  // Resolve distinct codes before expanding the mapping across the whole directory.
  await tx`CREATE TEMP TABLE core_postcode_codes ON COMMIT DROP AS
    WITH codes AS (
      SELECT DISTINCT msoa_code AS code, 'MSOA' AS kind FROM core_source_postcode
      UNION ALL
      SELECT DISTINCT icb_code, 'ICBs' FROM core_source_postcode
    )
    SELECT codes.code, codes.kind,
      CASE WHEN count(a.id) = 1 AND bool_and(t.name = codes.kind) THEN (array_agg(a.id))[1] END AS id
    FROM codes
    LEFT JOIN area a ON a.code = codes.code AND a.is_current
    LEFT JOIN area_type t ON t.id = a.area_type_id
    GROUP BY codes.code, codes.kind`;
  const invalid = await tx<{ code: string }[]>`
    SELECT DISTINCT code FROM core_postcode_codes WHERE id IS NULL ORDER BY code
  `;
  if (invalid.length)
    throw new Error(
      `Postcode codes without exactly one current area of the expected type: ${invalid.map(({ code }) => code || '(blank)').join(', ')}`,
    );
  await tx`ANALYZE core_postcode_codes`;
  const [changed] = await tx<{ inserted: number; updated: number }[]>`
    WITH changed AS (
      INSERT INTO postcode_area (postcode, msoa_area_id, icb_area_id)
      SELECT source.postcode, msoa.id, icb.id FROM core_source_postcode source
      JOIN core_postcode_codes msoa ON msoa.code = source.msoa_code AND msoa.kind = 'MSOA'
      JOIN core_postcode_codes icb ON icb.code = source.icb_code AND icb.kind = 'ICBs'
      LEFT JOIN postcode_area existing ON existing.postcode = source.postcode
      WHERE (existing.msoa_area_id, existing.icb_area_id) IS DISTINCT FROM (msoa.id, icb.id)
      ON CONFLICT (postcode) DO UPDATE SET
        msoa_area_id = excluded.msoa_area_id, icb_area_id = excluded.icb_area_id
      RETURNING OLD.postcode IS NULL AS was_insert
    )
    SELECT count(*) FILTER (WHERE was_insert)::int AS inserted,
      count(*) FILTER (WHERE NOT was_insert)::int AS updated FROM changed
  `;
  if (!changed) throw new Error('No core geography result for postcode');
  const removed = await tx`
    DELETE FROM postcode_area existing WHERE NOT EXISTS (
      SELECT 1 FROM core_source_postcode source WHERE source.postcode = existing.postcode
    )
  `;
  await tx`ANALYZE postcode_area`;
  return {
    summary: { ...changed, unchanged: expected - changed.inserted - changed.updated },
    orphaned: 0,
    removed: removed.count,
  };
}

export async function importGeographyCoreData(
  sql: postgres.Sql,
  manifest: GeographyManifest,
  directory = defaultDirectory,
): Promise<GeographyCoreDataImport> {
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('fphd-data-migration'))`;
    await stageGeography(tx, manifest, directory);
    const area = await upsertGeography(tx, 'area', manifest.files.area.rows);
    await tx`
      CREATE TEMP TABLE core_area_map ON COMMIT DROP AS
      SELECT source.id AS source_id, core.id AS core_id FROM core_source_area source
      JOIN area core ON core.code = source.code AND core.area_type_id = source.area_type_id
    `;
    await tx`ALTER TABLE core_area_map ADD PRIMARY KEY (source_id)`;
    await tx`
      UPDATE core_source_area_relationship relationship
      SET parent_area_id = parent.core_id, child_area_id = child.core_id
      FROM core_area_map parent, core_area_map child
      WHERE parent.source_id = relationship.parent_area_id AND child.source_id = relationship.child_area_id
    `;
    const ambiguous = await tx<{ parent: string }[]>`
      SELECT relationship.parent_area_id::text AS parent FROM area_relationship relationship
      JOIN core_source_area_relationship source ON source.parent_area_id = relationship.parent_area_id
        AND source.child_area_id = relationship.child_area_id
      GROUP BY relationship.parent_area_id, relationship.child_area_id HAVING count(*) > 1
      ORDER BY relationship.parent_area_id LIMIT 20
    `;
    if (ambiguous.length > 0)
      throw new Error('Core geography matches multiple relationship versions');
    const areaRelationship = await upsertGeography(
      tx,
      'area_relationship',
      manifest.files.area_relationship.rows,
    );
    const unmapped = await tx<{ id: string }[]>`
      SELECT neighbour.id FROM core_source_area_neighbour neighbour
      LEFT JOIN core_area_map anchor ON anchor.source_id = neighbour.area_id
      LEFT JOIN core_area_map peer ON peer.source_id = neighbour.neighbour_area_id
      WHERE anchor.core_id IS NULL OR peer.core_id IS NULL
      ORDER BY neighbour.id LIMIT 20
    `;
    if (unmapped.length) {
      throw new Error(
        `Core geography neighbours reference areas missing from the source: ${unmapped.map(({ id }) => id).join(', ')}`,
      );
    }
    await tx`
      UPDATE core_source_area_neighbour neighbour
      SET area_id = anchor.core_id, neighbour_area_id = peer.core_id
      FROM core_area_map anchor, core_area_map peer
      WHERE anchor.source_id = neighbour.area_id AND peer.source_id = neighbour.neighbour_area_id
    `;
    const areaNeighbour = await upsertGeography(
      tx,
      'area_neighbour',
      manifest.files.area_neighbour.rows,
    );
    const areaCategory = await importAreaCategories(tx, manifest.files.area_category.rows);
    const postcode = manifest.files.postcode;
    const postcodes = postcode
      ? await importPostcodes(tx, `${directory}/${postcode.file}`, postcode.rows)
      : undefined;
    await tx`ANALYZE area, area_relationship, area_neighbour, area_category`;
    return {
      area,
      area_relationship: areaRelationship,
      area_neighbour: areaNeighbour,
      area_category: areaCategory,
      ...(postcodes && { postcode: postcodes }),
    };
  });
}
