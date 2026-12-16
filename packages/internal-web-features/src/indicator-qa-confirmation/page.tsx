import {
  type QaConfirmationField,
  qaConfirmationSection,
} from '@fphd/internal-api-features/contract';
import { Checkboxes, firstCheckboxId } from '@fphd/ui';

import {
  IndicatorSectionForm,
  QUESTION_HEADING_SIZE,
  type SectionPageProps,
} from '../indicator-section-form.tsx';

interface QaConfirmationPageProps extends SectionPageProps<QaConfirmationField> {
  /** Whether the draft updates a live indicator, which the question and hint name. */
  isUpdate: boolean;
}

// The question is the page's h1, inside the legend.
export function QaConfirmationPage({ isUpdate, ...form }: QaConfirmationPageProps) {
  const { fieldErrors, values } = form;
  const draft = isUpdate ? 'update' : 'indicator';
  const question = `Have you done a QA check for this ${draft}?`;

  return (
    <IndicatorSectionForm
      form={form}
      fieldIds={{ qaConfirmed: firstCheckboxId('qaConfirmed') }}
      section={qaConfirmationSection}
      questionIsHeading
      title={question}
    >
      <Checkboxes
        defaultValue={values.qaConfirmed}
        error={fieldErrors.qaConfirmed}
        hint={`You must be a different team member to the one who created this ${draft}`}
        label={question}
        labelClassModifiers={QUESTION_HEADING_SIZE}
        labelHeading="h1"
        name="qaConfirmed"
        options={[{ label: 'Yes', value: 'yes' }]}
      />
    </IndicatorSectionForm>
  );
}
