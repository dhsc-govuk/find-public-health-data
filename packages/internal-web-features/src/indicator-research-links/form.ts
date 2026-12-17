import {
  EARLIER_RESEARCH_LINK_PARTS,
  earlierResearchLinkFieldName,
  type ResearchLinksField,
  type ResearchLinksFormValues,
} from '@fphd/internal-api-features/contract';

import { readFormValues } from '../form/form-values.ts';
import type { FormFailure } from '../form/indicator-section.ts';
import { type ListIntent, readListIntent, readListItems } from '../form/list-form.ts';

/** The page as the action re-renders it: after a refusal, or with an earlier link removed. */
export type ResearchLinksPageState = FormFailure<ResearchLinksField, ResearchLinksFormValues>;

/** The form as sent, and which of its buttons sent it; a field not sent is empty. */
export function readResearchLinksForm(formData: FormData): {
  values: ResearchLinksFormValues;
  intent: ListIntent;
} {
  return {
    values: {
      ...readFormValues(formData, ['hasResearchLink', 'researchLinkUrl', 'researchLinkText']),
      earlierResearchLinks: readListItems(
        formData,
        EARLIER_RESEARCH_LINK_PARTS,
        earlierResearchLinkFieldName,
      ),
    },
    intent: readListIntent(formData),
  };
}

/** The page without the earlier link at `index`, keeping everything typed elsewhere. */
export function withEarlierLinkRemoved(
  values: ResearchLinksFormValues,
  index: number,
): ResearchLinksPageState {
  return {
    values: {
      ...values,
      earlierResearchLinks: values.earlierResearchLinks.filter((_, at) => at !== index),
    },
    fieldErrors: {},
  };
}
