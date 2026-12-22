import { Checkboxes, firstCheckboxId, firstRadioId, Radios } from '@fphd/ui';

import {
  QUESTION_HEADING_SIZE,
  QuestionForm,
  type QuestionPageProps,
} from '../form/question-form.tsx';
import {
  type DataTableUpdateField,
  type DataTableUpdateValues,
  PART_KINDS,
} from './update-form.ts';

const QUESTION = 'What data table update do you need to make?';

const KIND_LABELS: Record<(typeof PART_KINDS)[number], string> = {
  add: 'Add new data',
  revise: 'Revise existing data',
  correct: 'Correct existing data',
};

/** Asks an update how its data table changes the live indicator's data, before the upload. */
export function DataTableUpdatePage(
  form: Omit<QuestionPageProps<DataTableUpdateField, DataTableUpdateValues>, 'version'>,
) {
  const { fieldErrors, values } = form;
  // Shown without JavaScript whichever radio is chosen. With it, only while "Add, revise or
  // correct data" is.
  const kinds = (
    <Checkboxes
      defaultValue={values.updateKind}
      error={fieldErrors.updateKind}
      label="Select all that apply"
      name="updateKind"
      options={PART_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }))}
    />
  );

  return (
    <QuestionForm
      fieldIds={{
        dataTableUpdate: firstRadioId('dataTableUpdate'),
        updateKind: firstCheckboxId('updateKind'),
      }}
      fields={['dataTableUpdate', 'updateKind']}
      form={form}
      questionIsHeading
      title={QUESTION}
    >
      <Radios
        defaultValue={values.dataTableUpdate}
        error={fieldErrors.dataTableUpdate}
        label={QUESTION}
        labelClassModifiers={QUESTION_HEADING_SIZE}
        labelHeading="h1"
        name="dataTableUpdate"
        options={[
          { value: 'part', label: 'Add, revise or correct data', conditional: kinds },
          { value: 'replace', label: 'Replace all existing data' },
        ]}
      />
    </QuestionForm>
  );
}
