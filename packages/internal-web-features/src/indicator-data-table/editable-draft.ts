import { indicatorAdminDetailSchema } from '@fphd/internal-api-features/contract';
import { apiPath } from '@fphd/web-server/api-client';
import { apiContext } from '@fphd/web-server/api-context';
import { notFound } from '@fphd/web-server/not-found';
import type { LoaderFunctionArgs } from 'react-router';

import { requireEditableIndicator } from '../editable-indicator.ts';
import { requireIndicatorId } from '../indicator-id.ts';
import { lockedDraftRedirect } from '../locked-draft.ts';

/**
 * The draft a data table can be uploaded to, and whether it updates a live indicator. Only a draft
 * takes a data table, so a published indicator without one has no such pages.
 */
export async function requireUploadDraft({
  context,
  params,
}: Pick<LoaderFunctionArgs, 'context' | 'params'>): Promise<{ id: string; isUpdate: boolean }> {
  const id = requireIndicatorId(params);
  const indicator = await context
    .get(apiContext)
    .get(apiPath`/api/internal/indicators/${id}`, indicatorAdminDetailSchema);

  if (indicator.draftStatus === null) throw notFound();
  requireEditableIndicator(context, indicator);
  if (indicator.draftLocked) throw lockedDraftRedirect(context, id);

  return { id, isUpdate: indicator.indicatorStatus === 'live' };
}
