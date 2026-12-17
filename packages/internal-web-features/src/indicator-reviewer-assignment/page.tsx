import type { DraftReviewer, ReviewerOption } from '@fphd/internal-api-features/contract';
import { Button, DocumentTitle, GridColumn, GridRow, Select } from '@fphd/ui';

import { ADD_INTENT, focusesPicker, removeIntent } from '../form/list-form.ts';
import { IndicatorSectionForm, type SectionPageProps } from '../form/question-form.tsx';
import type { ReviewerAssignmentField, ReviewerAssignmentValues } from './form.ts';

const FIELDS: readonly ReviewerAssignmentField[] = ['addReviewer'];

const TITLE = 'Assign reviewers';

function optionLabel({ name, assignedIndicatorCount: count }: ReviewerOption): string {
  return `${name} (${count} ${count === 1 ? 'indicator' : 'indicators'} currently assigned)`;
}

interface ReviewerAssignmentPageProps
  extends SectionPageProps<ReviewerAssignmentField, ReviewerAssignmentValues> {
  options: readonly ReviewerOption[];
  /** Named even when no longer on offer, so the manager sees whom they would remove. */
  currentReviewers: readonly DraftReviewer[];
}

/**
 * A select and its Add button, then the reviewers listed so far, each carried in a hidden field
 * until Continue saves them. A listed reviewer leaves the select, so nobody is listed twice, and
 * once everyone is listed the select goes too. After an Add or a Remove, the select takes focus,
 * or the list does once the select has gone.
 */
export function ReviewerAssignmentPage({
  currentReviewers,
  options,
  ...form
}: ReviewerAssignmentPageProps) {
  const { fieldErrors, focus, values } = form;
  const focused = focusesPicker(focus);
  const known: readonly DraftReviewer[] = [...options, ...currentReviewers];
  const listed = values.reviewerIds.flatMap(
    (id) => known.find((reviewer) => reviewer.id === id) ?? [],
  );
  const offered = options.filter(({ id }) => !values.reviewerIds.includes(id));
  const allListed = offered.length === 0 && listed.length > 0;

  // With nobody to offer and nobody listed, there is nothing to choose, so no form either.
  if (offered.length === 0 && listed.length === 0) {
    return (
      <>
        <DocumentTitle hasErrors={false} pageTitle={TITLE} />
        <GridRow>
          <GridColumn width="two-thirds">
            <h1 className="govuk-heading-xl">{TITLE}</h1>
            <p className="govuk-body">
              There are no reviewers available to assign to this indicator.
            </p>
          </GridColumn>
        </GridRow>
      </>
    );
  }

  return (
    <IndicatorSectionForm continueOnEnter fields={FIELDS} form={form} title={TITLE}>
      <input name="submissionNumber" type="hidden" value={values.submissionNumber} />
      {values.previousReviewerIds.map((id) => (
        <input key={id} name="previousReviewerIds" type="hidden" value={id} />
      ))}
      <div className="govuk-!-margin-bottom-6">
        {/* The select with its Add button below it, while anyone is left to add. */}
        {allListed ? null : (
          <>
            <Select
              autoFocus={focused}
              defaultValue={values.addReviewer}
              error={fieldErrors.addReviewer}
              label="Reviewer"
              labelClassModifiers="m"
              name="addReviewer"
              options={[
                { label: 'Select', value: '' },
                ...offered.map((option) => ({ label: optionLabel(option), value: option.id })),
              ]}
            />
            <Button
              classModifiers="secondary"
              className="fphd-add-button"
              name="intent"
              value={ADD_INTENT}
            >
              Add reviewer
            </Button>
          </>
        )}
        {listed.length === 0 ? null : (
          <ul
            aria-label="Reviewers"
            // biome-ignore lint/a11y/noAutofocus: the user's Add removed the select that had focus.
            autoFocus={focused && allListed}
            className="fphd-added-list"
            tabIndex={focused && allListed ? -1 : undefined}
          >
            {listed.map(({ id, name }, index) => (
              <li className="fphd-added-list__item" key={id}>
                <input name="reviewerIds" type="hidden" value={id} />
                <span>{name}</span>
                <Button
                  classModifiers="secondary"
                  className="govuk-!-margin-bottom-0"
                  name="intent"
                  value={removeIntent(index)}
                >
                  {'Remove '}
                  <span className="govuk-visually-hidden">reviewer {name}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </IndicatorSectionForm>
  );
}
