import { type Database, schema, type Transaction } from '@fphd/db';
import { asc, eq } from 'drizzle-orm';

const { indicatorVersion, indicatorVersionBatch } = schema;

/** The upload batches that make up the version's data, oldest first. */
export async function versionBatchIdsOf(
  db: Database | Transaction,
  versionId: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: indicatorVersionBatch.uploadBatchId })
    .from(indicatorVersionBatch)
    .where(eq(indicatorVersionBatch.indicatorVersionId, versionId))
    .orderBy(asc(indicatorVersionBatch.position));
  return rows.map(({ id }) => id);
}

async function insertVersionBatches(
  tx: Pick<Database, 'insert'>,
  version: { id: string; indicatorId: string },
  batchIds: readonly string[],
): Promise<void> {
  if (batchIds.length === 0) return;
  await tx.insert(indicatorVersionBatch).values(
    batchIds.map((uploadBatchId, position) => ({
      indicatorVersionId: version.id,
      indicatorId: version.indicatorId,
      position,
      uploadBatchId,
    })),
  );
}

/**
 * Makes the batches given, oldest first, the whole of the version's data, and answers the list it
 * replaced. The version's `upload_batch_id` is always the last batch of its list, so nothing else
 * in the app changes either on an existing version. The publisher confirmed the data the version
 * had before, so the confirmation is cleared.
 */
export async function replaceVersionBatches(
  tx: Pick<Database, 'delete' | 'insert' | 'update'>,
  version: { id: string; indicatorId: string },
  batchIds: readonly string[],
): Promise<string[]> {
  await tx
    .update(indicatorVersion)
    .set({ uploadBatchId: batchIds.at(-1) ?? null, dataTableConfirmedAt: null })
    .where(eq(indicatorVersion.id, version.id));
  const removed = await tx
    .delete(indicatorVersionBatch)
    .where(eq(indicatorVersionBatch.indicatorVersionId, version.id))
    .returning();
  await insertVersionBatches(tx, version, batchIds);
  return removed
    .toSorted((a, b) => a.position - b.position)
    .map(({ uploadBatchId }) => uploadBatchId);
}

/**
 * Gives a new version the list of the version it was copied from, and answers it. The copy
 * already has the other version's `upload_batch_id`, which is the last batch of the same list.
 */
export async function copyVersionBatches(
  tx: Transaction,
  fromVersionId: string,
  version: { id: string; indicatorId: string },
): Promise<string[]> {
  const batchIds = await versionBatchIdsOf(tx, fromVersionId);
  await insertVersionBatches(tx, version, batchIds);
  return batchIds;
}
