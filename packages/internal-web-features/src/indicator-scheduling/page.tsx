import {
  type PublishingDateTimeField,
  publishingDateTimeFields,
} from '@fphd/internal-api-features/contract';

import { QuestionForm, type QuestionPageProps } from '../form/question-form.tsx';
import { PublishingDateFields, publishingDateFieldIds } from '../publishing-date-fields.tsx';
import { SHOWN_FIELD } from './loader.ts';

interface PublicationDatePageProps
  extends Omit<QuestionPageProps<PublishingDateTimeField>, 'version'> {
  /** The date the page first showed, which the save sends back. */
  shownScheduledPublishAt: string;
}

/** The approved indicator's date and time, for an admin to confirm as they are or change. */
export function PublicationDatePage({
  shownScheduledPublishAt,
  ...form
}: PublicationDatePageProps) {
  return (
    <QuestionForm
      fieldIds={publishingDateFieldIds}
      form={form}
      fields={publishingDateTimeFields.options}
      submitLabel="Submit"
      title="Review publication date"
    >
      <input name={SHOWN_FIELD} type="hidden" value={shownScheduledPublishAt} />
      <PublishingDateFields
        dateHint="Use numbers only in the format DD MM YYYY."
        fieldErrors={form.fieldErrors}
        values={form.values}
      />
    </QuestionForm>
  );
}
