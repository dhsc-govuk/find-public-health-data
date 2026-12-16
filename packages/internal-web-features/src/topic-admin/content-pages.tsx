import {
  A,
  Button,
  DocumentTitle,
  ErrorSummary,
  type FieldError,
  GridColumn,
  GridRow,
  Markdown,
  Textarea,
} from '@fphd/ui';

import { VERSION_FIELD } from '../edit-version.ts';
import type { TopicContentPageData } from './content-loader.ts';
import type { PageContentRow } from './page-content-rows.ts';
import { editPageContentPath, pageContentTabPath } from './paths.ts';

/**
 * The overview's Page content tab: each field of the topic's page content, as the public page
 * shows its markdown, and a link to edit it. The field's label heads its row.
 */
export function PageContentTab({
  topicId,
  rows,
}: {
  topicId: string;
  rows: readonly PageContentRow[];
}) {
  return (
    <>
      <h2 className="govuk-heading-m" id="page-content-heading">
        Page content
      </h2>
      <table aria-labelledby="page-content-heading" className="govuk-table">
        <thead className="govuk-table__head">
          <tr className="govuk-table__row">
            <th className="govuk-table__header" scope="col">
              Field
            </th>
            <th className="govuk-table__header" scope="col">
              Content
            </th>
            <th className="govuk-table__header" scope="col">
              Edit
            </th>
          </tr>
        </thead>
        <tbody className="govuk-table__body">
          {rows.map(({ field, label, html }) => (
            <tr className="govuk-table__row" key={field}>
              <th className="govuk-table__header" scope="row">
                {label}
              </th>
              <td className="govuk-table__cell">
                {html === null ? 'No content added' : <Markdown html={html} />}
              </td>
              <td className="govuk-table__cell">
                <A href={editPageContentPath(topicId, field)}>
                  {'Edit '}
                  <span className="govuk-visually-hidden">{label}</span>
                </A>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

interface EditPageContentPageProps extends TopicContentPageData {
  fieldErrors?: { content?: string | undefined } | undefined;
  formError?: string | undefined;
  /** What was typed into a rejected save, in place of the stored text. */
  content?: string | undefined;
  /** The version a rejected save answered with, in place of the one the page loaded. */
  savedVersion?: string | undefined;
}

// The field's label is the page's h1. A plain form posting back to its own page behaves the same
// with and without JavaScript.
export function EditPageContentPage({
  topic,
  label,
  text,
  version,
  fieldErrors = {},
  formError,
  content,
  savedVersion,
}: EditPageContentPageProps) {
  const errors: FieldError[] =
    fieldErrors.content === undefined ? [] : [{ name: 'content', message: fieldErrors.content }];

  return (
    <GridRow>
      <GridColumn width="two-thirds">
        <DocumentTitle hasErrors={errors.length > 0 || formError !== undefined} pageTitle={label} />
        <ErrorSummary errors={errors} formError={formError} />
        <form method="post">
          <input name={VERSION_FIELD} type="hidden" value={savedVersion ?? version} />
          <Textarea
            defaultValue={content ?? text}
            error={fieldErrors.content}
            label={label}
            labelClassModifiers="xl"
            labelHeading="h1"
            name="content"
            rows={10}
          />
          <div className="govuk-button-group">
            <Button type="submit">Save</Button>
            <A href={pageContentTabPath(topic.id)}>Cancel</A>
          </div>
        </form>
      </GridColumn>
    </GridRow>
  );
}
