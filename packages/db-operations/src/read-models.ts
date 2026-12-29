import { createDbFromTransaction, schema } from '@fphd/db';
import {
  type ReadModelRebuildEvent,
  type ReadModelTiming,
  rebuildReadModelTables as rebuildTables,
  refreshIndicatorReadModels,
} from '@fphd/internal-read-models';
import { OBSERVATION_SERIES_VERSION } from '@fphd/utils/observation-series';
import type postgres from 'postgres';

export interface ReadModelRebuildProgress {
  indicatorId: string;
  milliseconds: number;
  timings: ReadModelTiming[];
}

export async function rebuildReadModels(
  sql: postgres.Sql,
  onProgress?: (progress: ReadModelRebuildProgress) => void,
): Promise<void> {
  // Transaction facades leave the caller's timestamp parsers and JSON serializers intact;
  // wrapping its raw client directly changes subsequent data-migration queries.
  const indicators = await sql.begin(async (tx) => {
    const db = createDbFromTransaction(tx);
    // Include stale derived rows, whose indicator may no longer exist or be published.
    const ids = db
      .select({ id: schema.indicator.id })
      .from(schema.indicator)
      .union(db.select({ id: schema.availableData.indicatorId }).from(schema.availableData))
      .union(db.select({ id: schema.observationRange.indicatorId }).from(schema.observationRange))
      .union(db.select({ id: schema.observationSeries.indicatorId }).from(schema.observationSeries))
      .union(
        db
          .select({ id: schema.observationSeriesBatch.indicatorId })
          .from(schema.observationSeriesBatch),
      )
      .as('rebuild_indicators');
    return db.select().from(ids).orderBy(ids.id);
  });
  for (const { id: indicatorId } of indicators) {
    const timings: ReadModelTiming[] = [];
    const started = performance.now();
    await sql.begin((tx) =>
      refreshIndicatorReadModels(createDbFromTransaction(tx), indicatorId, (timing) =>
        timings.push(timing),
      ),
    );
    onProgress?.({ indicatorId, milliseconds: performance.now() - started, timings });
  }
  await analyzeReadModels(sql);
}

/** The transaction-aware body, so a caller can commit a seed and this rebuild as one. */
export function rebuildReadModelTables(
  tx: postgres.TransactionSql,
  onProgress?: (event: ReadModelRebuildEvent) => void,
): Promise<void> {
  return rebuildTables(createDbFromTransaction(tx), onProgress);
}

export async function analyzeReadModels(sql: postgres.Sql): Promise<void> {
  await sql`ANALYZE available_data`;
  await sql`ANALYZE observation_range`;
  await sql`ANALYZE observation_series`;
  await sql`ANALYZE observation_series_batch`;
}

/** Published indicators whose stored series the public API can't use, by the reason. */
export interface UnusableSeries {
  /** The version the public API reads, `OBSERVATION_SERIES_VERSION`. */
  expectedVersion: number;
  /** The stored series were built at another version. */
  otherVersion: number;
  /** The published batch has no row in `observation_series_batch`. */
  missing: number;
}

/**
 * Counts the published indicators whose series the public API works out from their observations,
 * because the stored ones are missing or were built at a version other than
 * `OBSERVATION_SERIES_VERSION`. A rebuild fixes both. It writes a row for every published batch,
 * even one with no observations, so an indicator is left out only if its published version has no
 * batch.
 */
export async function countUnusableSeries(sql: postgres.Sql): Promise<UnusableSeries> {
  const [counts] = await sql<Omit<UnusableSeries, 'expectedVersion'>[]>`
    SELECT
      count(*) FILTER (WHERE b.version <> ${OBSERVATION_SERIES_VERSION})::int AS "otherVersion",
      count(*) FILTER (WHERE b.version IS NULL)::int AS missing
    FROM current_published_version cpv
    JOIN indicator_version v ON v.id = cpv.id
    LEFT JOIN observation_series_batch b
      ON b.upload_batch_id = v.upload_batch_id AND b.indicator_id = cpv.indicator_id
    WHERE v.upload_batch_id IS NOT NULL
  `;
  return {
    expectedVersion: OBSERVATION_SERIES_VERSION,
    otherVersion: counts?.otherVersion ?? 0,
    missing: counts?.missing ?? 0,
  };
}
