// No @fphd/ui imports here, so the form unit-tests without the jsdom the components need.
import { dataUploadQuerySchema } from '@fphd/internal-api-features/contract';
import type { DataUpdateKind } from '@fphd/utils/data-update';

import type { FormFailure } from '../form/form-refusal.ts';
import { UPDATE_KINDS_PARAM } from '../paths.ts';

/** The kinds of update that change part of the live data, in the order the page lists them. */
export const PART_KINDS = ['add', 'revise', 'correct'] as const satisfies DataUpdateKind[];

/** What each kind of update is called, where it is chosen and where the choice is shown. */
export const KIND_LABELS: Record<DataUpdateKind, string> = {
  add: 'Add new data',
  revise: 'Revise existing data',
  correct: 'Correct existing data',
  replace: 'Replace all existing data',
};

export type DataTableUpdateField = 'dataTableUpdate' | 'updateKind';

/** The page as it is answered: which of its two radios is chosen, and the kinds that are ticked. */
export interface DataTableUpdateValues {
  dataTableUpdate: 'part' | 'replace' | '';
  updateKind: DataUpdateKind[];
}

export type DataTableUpdateFailure = FormFailure<DataTableUpdateField, DataTableUpdateValues>;

const MESSAGES = {
  dataTableUpdate: 'Select what data table update you need to make',
  updateKind: 'Select at least one type of data table update',
} as const satisfies Record<DataTableUpdateField, string>;

/** The page's answers for kinds chosen earlier, so a link back to it shows them. */
export function updateValuesOf(kinds: readonly DataUpdateKind[]): DataTableUpdateValues {
  if (kinds.length === 0) return { dataTableUpdate: '', updateKind: [] };
  return kinds.includes('replace')
    ? { dataTableUpdate: 'replace', updateKind: [] }
    : { dataTableUpdate: 'part', updateKind: [...kinds] };
}

function readValues(formData: FormData): DataTableUpdateValues {
  const update = formData.get('dataTableUpdate');
  const ticked = formData.getAll('updateKind');
  return {
    dataTableUpdate: update === 'part' || update === 'replace' ? update : '',
    updateKind: PART_KINDS.filter((kind) => ticked.includes(kind)),
  };
}

/** The kinds of update the form chooses, or the form with the error of the question left. */
export function readUpdateChoice(
  formData: FormData,
): { ok: true; kinds: DataUpdateKind[] } | { ok: false; failure: DataTableUpdateFailure } {
  const values = readValues(formData);
  const refuse = (field: DataTableUpdateField) => ({
    ok: false as const,
    failure: { values, fieldErrors: { [field]: MESSAGES[field] } },
  });

  // Without JavaScript the kinds are always shown, so some may be ticked beside "Replace".
  if (values.dataTableUpdate === 'replace') return { ok: true, kinds: ['replace'] };
  if (values.dataTableUpdate === '') return refuse('dataTableUpdate');
  return values.updateKind.length === 0
    ? refuse('updateKind')
    : { ok: true, kinds: values.updateKind };
}

/** Whether a page's address names any kinds of update, even ones that can't be chosen. */
export function hasUpdateKinds(request: Request): boolean {
  return new URL(request.url).searchParams.has(UPDATE_KINDS_PARAM);
}

/** The kinds of update in a page's address, none when it has none or they can't go together. */
export function updateKindsIn(request: Request): DataUpdateKind[] {
  const kinds = new URL(request.url).searchParams.get(UPDATE_KINDS_PARAM);
  const query = dataUploadQuerySchema.safeParse({ updateKind: kinds ? kinds.split('.') : [] });
  return query.success ? query.data.updateKind : [];
}
