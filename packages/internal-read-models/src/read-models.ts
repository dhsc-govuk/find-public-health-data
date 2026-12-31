import {
  cumulativePeriodsFor,
  type Database,
  observationRangeSql,
  observationSegmentSql,
  schema,
  type Transaction,
} from '@fphd/db';
import { and, asc, countDistinct, eq, isNotNull, isNull, max, or, sql } from 'drizzle-orm';

import { replaceObservationSeries } from './observation-series.ts';
import { visibleObservations } from './observation-visibility.ts';

/** The derived tables, so the rebuild, the seed's truncate and the row-count report agree. */
export const READ_MODEL_TABLES = [
  'available_data',
  'observation_range',
  'observation_series',
  'observation_series_batch',
] as const;

export interface ReadModelTiming {
  table: (typeof READ_MODEL_TABLES)[number];
  milliseconds: number;
}

type OnTiming = (timing: ReadModelTiming) => void;

/**
 * What a whole-table rebuild reports as it goes. A rebuild runs in one long transaction, so
 * these events are the only way to see which indicator and table a slow rebuild is on.
 */
export type ReadModelRebuildEvent =
  | { state: 'started'; indicatorId: string; shortId: number; position: number; total: number }
  | ({ state: 'table'; indicatorId: string } & ReadModelTiming)
  | { state: 'complete'; indicatorId: string; milliseconds: number };

/**
 * The batches that make up the version's data, oldest first. Throws if the last is not the batch the
 * version points at, because a rebuild would otherwise leave the indicator with the wrong data, or
 * none.
 */
async function batchIdsOf(
  tx: Database | Transaction,
  version: { id: string; uploadBatchId: string | null },
): Promise<string[]> {
  const { indicatorVersionBatch } = schema;
  const rows = await tx
    .select({ id: indicatorVersionBatch.uploadBatchId })
    .from(indicatorVersionBatch)
    .where(eq(indicatorVersionBatch.indicatorVersionId, version.id))
    .orderBy(asc(indicatorVersionBatch.position));
  const batchIds = rows.map(({ id }) => id);
  if ((batchIds.at(-1) ?? null) !== version.uploadBatchId) {
    throw new Error(`The list of batches of version ${version.id} does not end with its batch`);
  }
  return batchIds;
}

/**
 * Replaces one indicator's read-model rows without the indicator lock that
 * `refreshIndicatorReadModels` takes. Callers either hold a stronger lock already or, as the
 * diagnostics do, run it in a read-only transaction whose writes are only explained.
 */
export async function replaceReadModelRows(
  tx: Database | Transaction,
  indicatorId: string,
  onTiming?: OnTiming,
): Promise<void> {
  const {
    availableData,
    observationRange,
    observation: o,
    currentPublishedVersion,
    indicatorVersion,
    publishedArea: a,
    publishedAreaType: at,
    observationDimension: od,
    publishedDimensionType: dt,
    publishedDimensionValue: dv,
  } = schema;

  // Resolving the published batches and cutoff once avoids repeating the version lookup for each model.
  const [published] = await tx
    .select({
      id: indicatorVersion.id,
      uploadBatchId: indicatorVersion.uploadBatchId,
      publishedFrom: indicatorVersion.publishedFrom,
    })
    .from(currentPublishedVersion)
    .innerJoin(indicatorVersion, eq(indicatorVersion.id, currentPublishedVersion.id))
    .where(eq(currentPublishedVersion.indicatorId, indicatorId));
  const batchIds = published ? await batchIdsOf(tx, published) : [];
  const hasData = batchIds.length > 0;
  const publishedFrom = published?.publishedFrom ?? null;
  const visible = and(
    visibleObservations(indicatorId, batchIds, publishedFrom),
    eq(o.isCurrentSeries, true),
  );

  let started = performance.now();
  await tx.delete(availableData).where(eq(availableData.indicatorId, indicatorId));
  if (hasData) {
    await tx.insert(availableData).select(
      tx
        .select({
          indicatorId: o.indicatorId,
          areaTypeId: a.areaTypeId,
          areaTypeName: max(at.name).as('area_type_name'),
          areaCount: countDistinct(o.areaId).as('area_count'),
        })
        .from(o)
        .innerJoin(a, eq(a.id, o.areaId))
        .innerJoin(at, eq(at.id, a.areaTypeId))
        .where(visible)
        .groupBy(o.indicatorId, a.areaTypeId),
    );
  }
  onTiming?.({ table: 'available_data', milliseconds: performance.now() - started });

  started = performance.now();
  await tx.delete(observationRange).where(eq(observationRange.indicatorId, indicatorId));
  if (hasData) {
    const cumulativePeriods = cumulativePeriodsFor(tx, o, visible);
    // Keep aligned with the newest migration inserting into observation_range, which reads the
    // tables; a test runs both against a seed whose data is all published.
    const rangeObservations = tx.$with('range_observations').as(
      tx
        .select({
          indicatorId: o.indicatorId,
          displayGroup: at.displayGroup,
          fromDate: o.fromDate,
          toDate: o.toDate,
          value: o.value,
          segment: observationSegmentSql(dv.name, dt.name).as('segment'),
        })
        .from(o)
        .leftJoin(
          cumulativePeriods,
          and(
            eq(cumulativePeriods.indicatorId, o.indicatorId),
            eq(cumulativePeriods.dimensionKey, o.dimensionKey),
          ),
        )
        .innerJoin(a, eq(a.id, o.areaId))
        .innerJoin(at, eq(at.id, a.areaTypeId))
        .leftJoin(od, eq(od.observationId, o.id))
        .leftJoin(dt, eq(dt.id, od.dimensionTypeId))
        .leftJoin(dv, eq(dv.id, od.dimensionValueId))
        .where(
          and(
            isNotNull(o.value),
            isNotNull(at.displayGroup),
            visible,
            or(
              isNull(cumulativePeriods.periodType),
              eq(o.periodType, cumulativePeriods.periodType),
            ),
          ),
        )
        .groupBy(o.id, o.indicatorId, at.displayGroup, o.fromDate, o.toDate, o.value),
    );

    await tx
      .with(cumulativePeriods, rangeObservations)
      .insert(observationRange)
      .select(
        tx
          .select({
            indicatorId: rangeObservations.indicatorId,
            displayGroup: rangeObservations.displayGroup,
            fromDate: rangeObservations.fromDate,
            toDate: rangeObservations.toDate,
            segment: rangeObservations.segment,
            ...observationRangeSql(rangeObservations.value),
          })
          .from(rangeObservations)
          .groupBy(
            rangeObservations.indicatorId,
            rangeObservations.displayGroup,
            rangeObservations.fromDate,
            rangeObservations.toDate,
            rangeObservations.segment,
          ),
      );
  }
  onTiming?.({ table: 'observation_range', milliseconds: performance.now() - started });

  await replaceObservationSeries(tx, indicatorId, batchIds, publishedFrom, onTiming);
}

/**
 * Replaces one indicator's read-model rows from what is published for it, inside the caller's
 * transaction, so they change together with whatever published it. An indicator with nothing
 * published ends with no rows.
 */
export async function refreshIndicatorReadModels(
  tx: Database | Transaction,
  indicatorId: string,
  onTiming?: OnTiming,
): Promise<void> {
  // Publishing also updates this row. Serializing before reading the published batch prevents a
  // rebuild from committing an older batch over a publication that finished while it waited.
  await tx
    .select({ id: schema.indicator.id })
    .from(schema.indicator)
    .where(eq(schema.indicator.id, indicatorId))
    .for('no key update');
  await replaceReadModelRows(tx, indicatorId, onTiming);
}

/**
 * Rebuilds every indicator's read-model rows inside the caller's transaction. The lock lets
 * readers through but holds back a per-indicator refresh until the rebuild commits, so none can
 * commit between the rebuild's DELETE and its INSERT and collide with it on a primary key.
 */
export async function rebuildReadModelTables(
  tx: Database | Transaction,
  onProgress?: (event: ReadModelRebuildEvent) => void,
): Promise<void> {
  await tx.execute(
    sql`LOCK TABLE ${sql.raw(READ_MODEL_TABLES.join(', '))} IN SHARE ROW EXCLUSIVE MODE`,
  );
  for (const table of [
    schema.availableData,
    schema.observationRange,
    schema.observationSeries,
    schema.observationSeriesBatch,
  ]) {
    await tx.delete(table);
  }
  // The short id is logged with each indicator, so a rebuild that rolls back still names it in
  // a form that can be found in Fingertips or the package.
  const published = await tx
    .select({
      indicatorId: schema.currentPublishedVersion.indicatorId,
      shortId: schema.indicator.shortId,
    })
    .from(schema.currentPublishedVersion)
    .innerJoin(
      schema.indicator,
      eq(schema.indicator.id, schema.currentPublishedVersion.indicatorId),
    );
  for (const [index, { indicatorId, shortId }] of published.entries()) {
    onProgress?.({
      state: 'started',
      indicatorId,
      shortId,
      position: index + 1,
      total: published.length,
    });
    const started = performance.now();
    await replaceReadModelRows(tx, indicatorId, (timing) =>
      onProgress?.({ state: 'table', indicatorId, ...timing }),
    );
    onProgress?.({ state: 'complete', indicatorId, milliseconds: performance.now() - started });
  }
}
