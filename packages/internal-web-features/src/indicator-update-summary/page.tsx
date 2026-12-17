import {
  type UpdateSummaryField,
  updateSummarySection,
} from '@fphd/internal-api-features/contract';
import { Textarea } from '@fphd/ui';

import { QuestionForm, type QuestionPageProps } from '../form/question-form.tsx';

export function UpdateSummaryPage(form: QuestionPageProps<UpdateSummaryField>) {
  const { fieldErrors, values } = form;

  return (
    <QuestionForm
      form={form}
      section={updateSummarySection}
      title="What is the summary of this update?"
    >
      <Textarea
        defaultValue={values.updateSummary}
        error={fieldErrors.updateSummary}
        label="Update summary for consumer-facing indicator history"
        labelHeading="h2"
        name="updateSummary"
        rows={5}
      />
      <Textarea
        defaultValue={values.updateSummaryForReviewers}
        error={fieldErrors.updateSummaryForReviewers}
        label="Additional summary information for internal reviewers (optional)"
        labelHeading="h2"
        name="updateSummaryForReviewers"
        rows={5}
      />
    </QuestionForm>
  );
}
