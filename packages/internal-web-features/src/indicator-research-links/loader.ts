// No @fphd/ui imports here, so the loader and action unit-test without the jsdom the components need.
import {
  researchLinksAnswersSchema,
  researchLinksSection,
} from '@fphd/internal-api-features/contract';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { versionedAction } from '../edit-version.ts';
import {
  loadIndicatorSectionAnswers,
  saveIndicatorSectionValues,
} from '../form/indicator-section.ts';
import { withListFocus } from '../form/list-form.ts';
import { requireIndicatorId } from '../indicator-id.ts';
import {
  type ResearchLinksPageState,
  readResearchLinksForm,
  withEarlierLinkRemoved,
} from './form.ts';

/** The draft's answers: the link it adds, and the links earlier versions added. */
export async function loadResearchLinks(args: LoaderFunctionArgs) {
  const { id, answers, version } = await loadIndicatorSectionAnswers(
    args,
    researchLinksSection.key,
    researchLinksAnswersSchema,
  );

  return { id, values: researchLinksSection.formValues(answers), version };
}

/**
 * Each earlier link's Remove is a button of its own, which re-renders the page without that link
 * and saves nothing: the earlier links travel in the form until Continue saves them.
 */
export const submitResearchLinks = versionedAction(
  async (
    args: ActionFunctionArgs,
    { formData, version },
  ): Promise<ResearchLinksPageState | Response> => {
    const id = requireIndicatorId(args.params);
    const { intent, values } = readResearchLinksForm(formData);

    if (intent.to === 'remove') {
      const changed = withEarlierLinkRemoved(values, intent.index);
      return withListFocus(changed, intent, 'items', changed.values.earlierResearchLinks.length);
    }

    return saveIndicatorSectionValues(args.context, id, researchLinksSection, values, {
      answersSchema: researchLinksAnswersSchema,
      takeIn: (sent) => ({ values: sent, answers: sent }),
      version,
    });
  },
);
