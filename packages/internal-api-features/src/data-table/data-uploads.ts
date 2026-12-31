import { type RequestAuthenticator, requireApiActor } from '@fphd/api-server';
import { canEditIndicator } from '@fphd/auth/permissions';
import type { BlobStorage } from '@fphd/internal-storage';
import { type Request, type Response, Router } from 'express';
import { v7 as uuidv7 } from 'uuid';

import { deleteBlob } from '../blob-deletion.ts';
import {
  guardedIndicator,
  type IndicatorAccessReader,
  requireIndicatorAccess,
} from '../indicator-access.ts';
import type { InternalDataUploadRepository } from '../repositories.ts';
import type { UpdateKinds } from './data-upload-changes-repository.ts';
import {
  type DataUploadCreated,
  type DataUploadError,
  type DataUploadLatest,
  dataUploadQuerySchema,
} from './data-upload-contract.ts';
import { drainRequest, receiveDataTable, UploadAbortedError } from './data-upload-receive.ts';
import { elapsedMs, TimedUploadError, type UploadTimings } from './data-upload-timings.ts';

/** An upload route's draft, or the answer to give when the address names none. */
export type UploadDraftLookup =
  | { ok: true; indicatorId: string; draftId: string; isUpdate: boolean }
  | { ok: false; status: 404; body: { error: 'not_found' | 'no_draft' } }
  | { ok: false; status: 409; body: { error: 'locked' } };

/** Finds the draft of the indicator an upload route guards, without answering the request. */
export async function findUploadDraft(
  dataUploads: InternalDataUploadRepository,
  indicatorId: string,
): Promise<UploadDraftLookup> {
  const draft = await dataUploads.findDraft(indicatorId);

  // A published indicator is edited by opening a draft first, so until then there is nothing
  // to upload to.
  if (draft === undefined) return { ok: false, status: 404, body: { error: 'not_found' } };
  if (draft === null) return { ok: false, status: 404, body: { error: 'no_draft' } };
  if (draft.isLocked) return { ok: false, status: 409, body: { error: 'locked' } };

  return { ok: true, indicatorId, draftId: draft.id, isUpdate: draft.isUpdate };
}

/**
 * The kinds of update a query string asks for, or undefined when the draft can't take them. A draft
 * of an indicator that has never been published has nothing to change, so its kinds are null. An
 * update that names none replaces all the published data.
 */
function requestedKinds(query: unknown, isUpdate: boolean): UpdateKinds | undefined {
  const parsed = dataUploadQuerySchema.safeParse(query);
  if (!parsed.success) return undefined;
  const { updateKind } = parsed.data;
  if (isUpdate) return updateKind.length === 0 ? ['replace'] : updateKind;
  return updateKind.every((kind) => kind === 'replace') ? null : undefined;
}

/** Answers once the request is read to its end, so the answer never races an upload body. */
async function refuse(request: Request, response: Response, status: number, body: object) {
  await drainRequest(request);
  response.status(status).json(body);
}

/**
 * Refreshes the planner's statistics for the batch an upload loaded. A failure is logged and never
 * thrown: the upload has been saved, and the route deletes the file of an upload that throws.
 */
async function refreshStatistics(
  request: Request,
  dataUploads: InternalDataUploadRepository,
  logFields: { indicatorId: string; uploadBatchId: string },
): Promise<void> {
  try {
    const analyzeMs = await dataUploads.analyzeObservations();
    request.log.info({ ...logFields, analyzeMs }, 'Observation statistics refreshed after upload');
  } catch (error) {
    request.log.warn(
      { ...logFields, err: error },
      'Observation statistics not refreshed after upload',
    );
  }
}

/**
 * The data table upload: the file is streamed to storage as it arrives, then read back, checked
 * and loaded while the publisher waits. An update's upload is compared with the published data, and
 * either changes part of it or replaces all of it. Uploading again replaces the draft's last upload.
 */
export function dataUploadsRouter(
  dataUploads: InternalDataUploadRepository,
  indicators: IndicatorAccessReader,
  storage: BlobStorage,
  session: RequestAuthenticator,
): Router {
  const router = Router();
  const requireEditor = requireIndicatorAccess(session, indicators, canEditIndicator);

  router.post(
    '/api/internal/indicators/:id/data-uploads',
    requireEditor,
    async (request, response) => {
      const started = performance.now();
      const draft = await findUploadDraft(dataUploads, guardedIndicator(response).id);
      if (!draft.ok) {
        await refuse(request, response, draft.status, draft.body);
        return;
      }

      const updateKinds = requestedKinds(request.query, draft.isUpdate);
      if (updateKinds === undefined) {
        await refuse(request, response, 400, {
          error: 'invalid_update_kind',
        } satisfies DataUploadError);
        return;
      }

      // The stages' timings for the log line, with the receipt and the whole request around them.
      let receiveMs: number | undefined;
      const timingsWith = (stages: UploadTimings): UploadTimings => ({
        ...(receiveMs === undefined ? {} : { receiveMs }),
        ...stages,
        totalMs: elapsedMs(started),
      });

      const { indicatorId } = draft;
      const actor = requireApiActor(request, response);
      const batchId = uuidv7();
      const blobName = `${indicatorId}/${batchId}.csv`;
      const logFields = { indicatorId, uploadBatchId: batchId };

      const abandoned = new AbortController();
      response.on('close', () => {
        if (!response.writableFinished) abandoned.abort(new UploadAbortedError());
      });

      try {
        const received = await receiveDataTable(request, storage, blobName);
        receiveMs = elapsedMs(started);

        if (!received.ok) {
          await deleteBlob(request, storage, blobName);
          response.status(400).json({
            error: 'validation_failed',
            fieldErrors: { dataTable: received.message },
          } satisfies DataUploadError);
          return;
        }

        const { ok: _ok, ...file } = received;
        const result = await dataUploads.process(
          { batchId, indicatorId, blobName, actor, updateKinds, ...file },
          () => storage.get(blobName),
          abandoned.signal,
        );

        // The draft was locked or stopped being a draft while the file loaded.
        if (!result.ok && result.reason !== 'invalid') {
          await deleteBlob(request, storage, blobName);
          response.status(result.reason === 'locked' ? 409 : 404).json({ error: result.reason });
          return;
        }

        const timings = timingsWith(result.timings);
        if (result.ok) {
          request.log.info(
            {
              ...logFields,
              byteSize: file.byteSize,
              rowCount: result.rowCount,
              updateKinds,
              ...result.counts,
              timings,
            },
            'Data table uploaded',
          );
          response
            .status(201)
            .json({ id: batchId, rowCount: result.rowCount } satisfies DataUploadCreated);
        } else {
          request.log.info(
            {
              ...logFields,
              byteSize: file.byteSize,
              updateKinds,
              problems: result.problems.map(({ code }) => code),
              timings,
            },
            'Data table refused',
          );
          response.status(422).json({
            error: 'invalid_data_table',
            id: batchId,
            problems: result.problems,
          } satisfies DataUploadError);
        }

        // Only now are the deletions committed: a failure leaves an orphan blob, never a lost one.
        for (const name of result.deletedBlobNames) await deleteBlob(request, storage, name);

        // After the response, so a saved upload is never reported as having taken too long, and
        // last, so nothing waits for it.
        if (result.ok) await refreshStatistics(request, dataUploads, logFields);
      } catch (error) {
        await deleteBlob(request, storage, blobName);
        const timings = timingsWith(error instanceof TimedUploadError ? error.timings : {});
        if (abandoned.signal.aborted || error instanceof UploadAbortedError) {
          request.log.info({ ...logFields, timings }, 'Data table upload abandoned');
          return;
        }
        request.log.info({ ...logFields, timings }, 'Data table upload failed');
        throw error instanceof TimedUploadError ? error.cause : error;
      }
    },
  );

  router.get(
    '/api/internal/indicators/:id/data-uploads/latest',
    requireEditor,
    async (request, response) => {
      const draft = await findUploadDraft(dataUploads, guardedIndicator(response).id);
      if (!draft.ok) {
        await refuse(request, response, draft.status, draft.body);
        return;
      }

      const latest = await dataUploads.findLatest(draft.draftId);
      const body: DataUploadLatest = {
        latestUpload:
          latest === undefined ? null : { ...latest, uploadedAt: latest.uploadedAt.toISOString() },
      };

      response.status(200).json(body);
    },
  );

  return router;
}
