// No @fphd/ui imports here, so the loader and the action unit-test without the jsdom the components need.
import { type ActionFunctionArgs, type LoaderFunctionArgs, redirect } from 'react-router';

import { requireIndicatorId } from '../indicator-id.ts';
import { indicatorDataTablePath } from '../paths.ts';
import { requireUploadDraft } from './editable-draft.ts';
import {
  type DataTableUpdateFailure,
  readUpdateChoice,
  updateKindsIn,
  updateValuesOf,
} from './update-form.ts';

/** A new indicator has no live data to update, so its publisher goes straight to the upload page. */
export async function loadDataTableUpdate({ context, params, request }: LoaderFunctionArgs) {
  const { id, isUpdate } = await requireUploadDraft({ context, params });

  if (!isUpdate) throw redirect(indicatorDataTablePath(id));

  return { id, values: updateValuesOf(updateKindsIn(request)) };
}

/** Sends the publisher to the upload page with the kinds of update chosen, which it sends on. */
export async function chooseDataTableUpdate({
  params,
  request,
}: ActionFunctionArgs): Promise<DataTableUpdateFailure | Response> {
  const id = requireIndicatorId(params);
  const choice = readUpdateChoice(await request.formData());

  return choice.ok ? redirect(indicatorDataTablePath(id, choice.kinds)) : choice.failure;
}
