import { schema } from '@fphd/db';
import { and, eq, gte, inArray, type SQL, sql } from 'drizzle-orm';

const { observation, observationSuperseded } = schema;

/**
 * The observation is not one that another batch in the list replaced. A batch outside the list, such
 * as a draft's, replaces nothing here.
 */
function notReplacedWithin(batchIds: readonly string[]): SQL | undefined {
  // The only batch of a version can't replace its own rows, so there is nothing to look up.
  if (batchIds.length < 2) return undefined;
  // OFFSET 0 makes Postgres look up each observation by primary key. Without it, Postgres may turn
  // the check into a join, and choose one that takes minutes when the statistics of
  // observation_superseded are out of date, as they are just after an upload.
  return sql`NOT EXISTS (
    SELECT 1 FROM ${observationSuperseded}
    WHERE ${observationSuperseded.observationId} = ${observation.id}
      AND ${inArray(observationSuperseded.supersededBy, [...batchIds])}
    OFFSET 0
  )`;
}

/** The observations the batches make up together, leaving out those a later one of them replaced. */
export function observationsOfBatches(batchIds: readonly string[]) {
  return and(inArray(observation.uploadBatchId, [...batchIds]), notReplacedWithin(batchIds));
}

/**
 * The observations that make up a version's data, from the version's start date on. `batchIds` is
 * the version's whole list of batches. Read the list first and pass it here: joining to
 * `indicator_version_batch` instead hides from Postgres how many rows the batches hold, which made
 * the largest indicator's rebuild several times slower.
 */
export function visibleObservations(
  indicatorId: string,
  batchIds: readonly string[],
  publishedFrom: string | null,
) {
  return and(
    eq(observation.indicatorId, indicatorId),
    observationsOfBatches(batchIds),
    publishedFrom ? gte(observation.fromDate, publishedFrom) : undefined,
  );
}
