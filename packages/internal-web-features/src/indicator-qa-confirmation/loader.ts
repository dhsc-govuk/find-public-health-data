// No @fphd/ui imports here, so the loader unit-tests without the jsdom the components need.
import {
  qaConfirmationResponseSchema,
  qaConfirmationSection,
} from '@fphd/internal-api-features/contract';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { loadIndicatorSectionResponse, saveIndicatorSection } from '../form/indicator-section.ts';

/** The draft's answer, and whether it updates a live indicator, which the page's wording says. */
export async function loadQaConfirmation(args: LoaderFunctionArgs) {
  const { id, answers, version, isUpdate } = await loadIndicatorSectionResponse(
    args,
    qaConfirmationSection.key,
    qaConfirmationResponseSchema,
  );

  return { id, values: qaConfirmationSection.formValues(answers), version, isUpdate };
}

/**
 * Saves the answer. The API refuses a tick from outside the indicator's team, or from the
 * publisher who created the draft.
 */
export function saveQaConfirmation(args: ActionFunctionArgs) {
  return saveIndicatorSection(args, qaConfirmationSection);
}
