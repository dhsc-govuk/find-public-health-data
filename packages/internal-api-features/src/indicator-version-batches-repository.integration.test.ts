import { Readable } from 'node:stream';

import { schema } from '@fphd/db';
import { apiLogin, auditEntriesFor, createTestDb } from '@fphd/db/testing';
import { asc, eq } from 'drizzle-orm';
import { v7 as randomUuidV7 } from 'uuid';
import { afterAll, describe, expect, it } from 'vitest';

import { processDataUpload } from './data-table/data-upload-load-repository.ts';
import { discardDraft } from './indicator-discard-repository.ts';
import { createDraftFromPublished } from './indicator-publish-repository.ts';
import { ACTOR, AS_ACTOR, newDraft } from './indicator-repository.testing.ts';
import {
  replaceVersionBatches,
  versionBatchIdsOf,
} from './indicator-version-batches-repository.ts';
import { draftUpdatedAt } from './indicator-workflow.testing.ts';

const { indicatorVersion, indicatorVersionBatch, uploadBatch } = schema;

const testDb = await createTestDb({ template: 'core' });
// The writes run as internal_api, so its grants are tested too; the rest runs as the owner.
const internalDb = testDb.connectDb({ login: apiLogin('internal_api') });
const db = testDb.db;

afterAll(() => testDb.drop());

const VALID_CSV = 'area_code,period_start,period_end,value\nE92000001,2019-04-01,2020-03-31,83.8';
const REFUSED_CSV = 'area_code,period_start,period_end,value\nE99999999,2019-04-01,2020-03-31,1';

async function upload(indicatorId: string, content: string): Promise<string> {
  const batchId = randomUuidV7();
  await processDataUpload(
    internalDb,
    {
      batchId,
      indicatorId,
      blobName: `${indicatorId}/${batchId}.csv`,
      originalFilename: 'data.csv',
      byteSize: content.length,
      sha256: '0'.repeat(64),
      updateKinds: null,
      actor: AS_ACTOR,
    },
    async () => Readable.from([content]),
    new AbortController().signal,
  );
  return batchId;
}

async function versionOf(versionId: string) {
  const [row] = await db.select().from(indicatorVersion).where(eq(indicatorVersion.id, versionId));
  return row;
}

async function batchIdsOf(indicatorId: string): Promise<string[]> {
  const rows = await db
    .select({ id: uploadBatch.id })
    .from(uploadBatch)
    .where(eq(uploadBatch.indicatorId, indicatorId))
    .orderBy(asc(uploadBatch.id));
  return rows.map(({ id }) => id);
}

/** Inserts a batch uploaded to the version, with no rows. */
async function insertBatch(indicatorId: string, indicatorVersionId: string): Promise<string> {
  const [batch] = await db
    .insert(uploadBatch)
    .values({ indicatorId, indicatorVersionId, originalFilename: 'data.csv', uploadedBy: ACTOR })
    .returning({ id: uploadBatch.id });
  if (batch === undefined) throw new Error('inserted no batch');
  return batch.id;
}

/** A published indicator whose data is two batches, as an update that adds rows leaves it. */
async function publishedWithTwoBatches(name: string) {
  const { indicatorId, versionId } = await newDraft(db, name);
  const batchIds = [
    await insertBatch(indicatorId, versionId),
    await insertBatch(indicatorId, versionId),
  ];
  await db.transaction((tx) => replaceVersionBatches(tx, { id: versionId, indicatorId }, batchIds));
  await db
    .update(indicatorVersion)
    .set({ status: 'published', isLocked: true, publishedAt: new Date('2026-01-01T00:00:00Z') })
    .where(eq(indicatorVersion.id, versionId));
  return { indicatorId, publishedId: versionId, batchIds };
}

async function openedDraft(indicatorId: string): Promise<string> {
  const opened = await createDraftFromPublished(internalDb, indicatorId, AS_ACTOR);
  if (!opened.ok) throw new Error(`could not open a draft: ${opened.reason}`);
  return opened.versionId;
}

describe('replaceVersionBatches', () => {
  it('points the version at the last batch, clears its confirmation and answers the old list', async () => {
    const { indicatorId, publishedId, batchIds } = await publishedWithTwoBatches('Two batches');
    expect(await versionBatchIdsOf(db, publishedId)).toEqual(batchIds);
    expect(await versionOf(publishedId)).toMatchObject({ uploadBatchId: batchIds[1] });
    await db
      .update(indicatorVersion)
      .set({ dataTableConfirmedAt: new Date() })
      .where(eq(indicatorVersion.id, publishedId));
    const reversed = batchIds.toReversed();

    const replaced = await internalDb.transaction((tx) =>
      replaceVersionBatches(tx, { id: publishedId, indicatorId }, reversed),
    );

    expect(replaced).toEqual(batchIds);
    expect(await versionBatchIdsOf(db, publishedId)).toEqual(reversed);
    expect(await versionOf(publishedId)).toMatchObject({
      uploadBatchId: batchIds[0],
      dataTableConfirmedAt: null,
    });
  });
});

describe("a version's list of batches", () => {
  it('holds only the latest upload, and records each change in the audit log', async () => {
    const { indicatorId, versionId } = await newDraft(db, 'Uploaded twice');
    const first = await upload(indicatorId, VALID_CSV);
    expect(await versionBatchIdsOf(db, versionId)).toEqual([first]);

    const second = await upload(indicatorId, VALID_CSV);

    expect(await versionBatchIdsOf(db, versionId)).toEqual([second]);
    expect(await versionOf(versionId)).toMatchObject({ uploadBatchId: second });
    expect(await batchIdsOf(indicatorId)).toEqual([second]);
    const [entry] = await auditEntriesFor(db, second);
    expect(entry).toMatchObject({
      action: 'upload_batch.loaded',
      changes: { uploadBatchIds: { before: [first], after: [second] } },
    });
  });

  // A draft from before the lists, or from an app that didn't know about them, has none.
  it('starts from the first upload to a draft that has a batch but no list', async () => {
    const { indicatorId, versionId } = await newDraft(db, 'Uploaded before the lists');
    await upload(indicatorId, VALID_CSV);
    await db
      .delete(indicatorVersionBatch)
      .where(eq(indicatorVersionBatch.indicatorVersionId, versionId));

    const second = await upload(indicatorId, VALID_CSV);

    expect(await versionBatchIdsOf(db, versionId)).toEqual([second]);
    expect(await batchIdsOf(indicatorId)).toEqual([second]);
  });

  it('stays as it was after a refused upload', async () => {
    const { indicatorId, versionId } = await newDraft(db, 'Loaded, then refused');
    const loaded = await upload(indicatorId, VALID_CSV);

    await upload(indicatorId, REFUSED_CSV);

    expect(await versionBatchIdsOf(db, versionId)).toEqual([loaded]);
    expect(await versionOf(versionId)).toMatchObject({ uploadBatchId: loaded });
  });

  it('is copied whole to an update, and recorded in the audit log', async () => {
    const { indicatorId, publishedId, batchIds } = await publishedWithTwoBatches('Copied list');

    const draftId = await openedDraft(indicatorId);

    expect(await versionBatchIdsOf(db, draftId)).toEqual(batchIds);
    expect(await versionBatchIdsOf(db, publishedId)).toEqual(batchIds);
    expect(await versionOf(draftId)).toMatchObject({ uploadBatchId: batchIds[1] });
    const entries = await auditEntriesFor(db, indicatorId);
    expect(entries.at(-1)).toMatchObject({
      action: 'indicator.draft_created_from_published',
      changes: { uploadBatchIds: { before: [], after: batchIds } },
    });
  });

  it("keeps every batch of the published version's when an update's upload replaces them", async () => {
    const { indicatorId, publishedId, batchIds } = await publishedWithTwoBatches('Replaced list');
    const draftId = await openedDraft(indicatorId);

    const own = await upload(indicatorId, VALID_CSV);

    expect(await versionBatchIdsOf(db, draftId)).toEqual([own]);
    expect(await versionBatchIdsOf(db, publishedId)).toEqual(batchIds);
    expect(await batchIdsOf(indicatorId)).toEqual([...batchIds, own].sort());
  });

  it('goes with a discarded update, which keeps every published batch', async () => {
    const { indicatorId, publishedId, batchIds } = await publishedWithTwoBatches('Discarded list');
    const draftId = await openedDraft(indicatorId);
    const own = await upload(indicatorId, VALID_CSV);

    const result = await discardDraft(
      internalDb,
      indicatorId,
      await draftUpdatedAt(db, draftId),
      AS_ACTOR,
    );

    expect(result).toMatchObject({ ok: true });
    expect(await versionBatchIdsOf(db, draftId)).toEqual([]);
    expect(await versionBatchIdsOf(db, publishedId)).toEqual(batchIds);
    expect(await batchIdsOf(indicatorId)).toEqual(batchIds);
    const entries = await auditEntriesFor(db, indicatorId);
    expect(entries.at(-1)).toMatchObject({
      action: 'indicator.draft_discarded',
      changes: { uploadBatchIds: { before: [own], after: [] } },
    });
  });

  // No other version should list a batch uploaded to the draft. If one did, its data would be lost.
  it('protects its batches from an upload to another version', async () => {
    const { indicatorId, publishedId, batchIds } = await publishedWithTwoBatches('Protected list');
    const draftId = await openedDraft(indicatorId);
    const listed = await insertBatch(indicatorId, draftId);
    await db.transaction((tx) =>
      replaceVersionBatches(tx, { id: publishedId, indicatorId }, [listed, ...batchIds]),
    );

    await upload(indicatorId, VALID_CSV);

    expect(await batchIdsOf(indicatorId)).toContain(listed);
  });

  it('stops an update being discarded with a batch another version lists', async () => {
    const { indicatorId, publishedId, batchIds } = await publishedWithTwoBatches('Kept in a list');
    const draftId = await openedDraft(indicatorId);
    const listed = await insertBatch(indicatorId, draftId);
    await db.transaction((tx) =>
      replaceVersionBatches(tx, { id: publishedId, indicatorId }, [listed, ...batchIds]),
    );

    const shown = await draftUpdatedAt(db, draftId);
    await expect(discardDraft(internalDb, indicatorId, shown, AS_ACTOR)).rejects.toMatchObject({
      cause: { constraint_name: 'upload_batch_indicator_version_fk' },
    });

    expect(await batchIdsOf(indicatorId)).toContain(listed);
    expect(await versionBatchIdsOf(db, publishedId)).toEqual([listed, ...batchIds]);
  });
});
