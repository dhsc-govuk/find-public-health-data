import type { TopicFieldErrors } from '@fphd/internal-api-features/contract';
import {
  A,
  Button,
  DocumentTitle,
  ErrorSummary,
  type FieldError,
  firstRadioId,
  formatDate,
  GridColumn,
  GridRow,
  NotificationBanner,
  PageIntro,
  Radios,
  Table,
  Tabs,
  TextInput,
} from '@fphd/ui';

import { VERSION_FIELD } from '../edit-version.ts';
import { REMOVE_SUBTOPIC_FIELD, type TopicFormValues } from './form.ts';
import type {
  SubtopicAdmin,
  SubtopicPageData,
  TopicAdminDetail,
  TopicAdminDetailWithLinkCount,
  TopicAdminSummary,
  TopicOverview,
} from './loader.ts';
import {
  deleteTopicPath,
  liveTopicPath,
  NEW_TOPIC_PATH,
  newSubtopicPath,
  removeSubtopicPath,
  renameSubtopicPath,
  renameTopicPath,
  topicOverviewPath,
} from './paths.ts';

export const TOPICS_HEADING = 'Topics';
const NEW_TOPIC_HEADING = 'What is the name of the topic?';
const RENAME_TOPIC_HEADING = 'Change topic name';
const NEW_SUBTOPIC_HEADING = 'What is the name of the sub-topic?';
const RENAME_SUBTOPIC_HEADING = 'Change sub-topic name';

const EMPTY_VALUES: TopicFormValues = { title: '' };

function indicatorsLinked(count: number): string {
  return count === 1 ? '1 indicator is linked' : `${count} indicators are linked`;
}

function toErrorSummary(fieldErrors: TopicFieldErrors): FieldError[] {
  return fieldErrors.title === undefined ? [] : [{ name: 'title', message: fieldErrors.title }];
}

function Notification({ text }: { text: string | undefined }) {
  return text === undefined ? null : (
    <NotificationBanner disableAutoFocus type="success">
      {text}
    </NotificationBanner>
  );
}

export function TopicDashboardPage({
  topics,
  notification,
}: {
  topics: TopicAdminSummary[];
  notification?: string | undefined;
}) {
  return (
    <>
      <Notification text={notification} />
      <h1 className="govuk-heading-xl">{TOPICS_HEADING}</h1>
      <Button classModifiers="success" href={NEW_TOPIC_PATH}>
        Add a topic
      </Button>
      <Table
        aria-label="Topics, by name"
        headings={{ title: 'Topic', updatedAt: 'Last edited', lastEditedBy: 'Last edited by' }}
        keys={['title', 'updatedAt', 'lastEditedBy']}
        data={topics.map((topic) => ({
          title: <A href={topicOverviewPath(topic.id)}>{topic.title}</A>,
          updatedAt: <time dateTime={topic.updatedAt}>{formatDate(topic.updatedAt)}</time>,
          lastEditedBy: topic.lastEditedBy,
        }))}
      />
    </>
  );
}

function ActionsTab({ topic }: { topic: TopicAdminDetailWithLinkCount }) {
  return (
    <>
      <h2 className="govuk-heading-m">Actions</h2>
      <ul className="govuk-list">
        <li>
          <A href={renameTopicPath(topic.id)}>Rename topic</A>
        </li>
        <li>
          <A href={liveTopicPath(topic.slug)}>View live topic page</A>
        </li>
        {topic.linkedIndicatorCount === 0 ? (
          <li>
            <A href={deleteTopicPath(topic.id)}>Delete topic</A>
          </li>
        ) : null}
      </ul>
      {topic.linkedIndicatorCount === 0 ? null : (
        <p className="govuk-body">
          {indicatorsLinked(topic.linkedIndicatorCount)} to this topic. You cannot delete a topic
          while indicators are linked to it.
        </p>
      )}
    </>
  );
}

function SubtopicsTab({ topicId, subtopics }: { topicId: string; subtopics: SubtopicAdmin[] }) {
  return (
    <>
      <h2 className="govuk-heading-m">Sub-topics</h2>
      <p className="govuk-body">
        <A href={newSubtopicPath(topicId)}>Add a sub-topic</A>
      </p>
      {subtopics.length === 0 ? (
        <p className="govuk-body">This topic has no sub-topics yet.</p>
      ) : (
        <Table
          aria-label="Sub-topics, by name"
          headings={{ title: 'Sub-topic', actions: 'Actions' }}
          keys={['title', 'actions']}
          data={subtopics.map((subtopic) => ({
            title: subtopic.title,
            actions: (
              <>
                <A href={renameSubtopicPath(topicId, subtopic.id)}>
                  {'Edit '}
                  <span className="govuk-visually-hidden">{subtopic.title}</span>
                </A>{' '}
                |{' '}
                <A href={removeSubtopicPath(topicId, subtopic.id)}>
                  {'Remove '}
                  <span className="govuk-visually-hidden">{subtopic.title}</span>
                </A>
              </>
            ),
          }))}
        />
      )}
    </>
  );
}

/** The overview's h1 and title: the topic's name, or a plain heading when the loader failed. */
export function topicOverviewHeading(data?: { topic: { title: string } }): string {
  return data?.topic.title ?? 'Topic';
}

export function TopicOverviewPage({
  topic,
  notification,
}: {
  topic: TopicOverview;
  notification?: string | undefined;
}) {
  return (
    <GridRow>
      <GridColumn width="two-thirds">
        <Notification text={notification} />
        <h1 className="govuk-heading-xl govuk-!-margin-bottom-2">
          {topicOverviewHeading({ topic })}
        </h1>
        <p className="govuk-body govuk-!-margin-bottom-6">
          Last edited <time dateTime={topic.updatedAt}>{formatDate(topic.updatedAt, 'long')}</time>{' '}
          by {topic.lastEditedBy}
        </p>
        <Tabs
          items={[
            { id: 'actions', label: 'Actions', content: <ActionsTab topic={topic} /> },
            {
              id: 'subtopics',
              label: 'Sub-topics',
              content: <SubtopicsTab subtopics={topic.subtopics} topicId={topic.id} />,
            },
          ]}
          paramKey="tab"
        />
      </GridColumn>
    </GridRow>
  );
}

interface TopicNameFormProps {
  fieldErrors: TopicFieldErrors;
  formError: string | undefined;
  heading: string;
  values: TopicFormValues;
  /** The version of the topic when the rename page was shown. The form sends it back. */
  version?: string | undefined;
}

// The question is the page's h1. The field's label repeats it for screen readers only. A plain
// form posting back to its own page behaves the same with and without JavaScript.
function TopicNameForm({ fieldErrors, formError, heading, values, version }: TopicNameFormProps) {
  const errors = toErrorSummary(fieldErrors);

  return (
    <GridRow>
      <GridColumn width="two-thirds">
        <DocumentTitle
          hasErrors={errors.length > 0 || formError !== undefined}
          pageTitle={heading}
        />
        <ErrorSummary errors={errors} formError={formError} />
        <PageIntro title={heading}>
          <form method="post">
            {version === undefined ? null : (
              <input name={VERSION_FIELD} type="hidden" value={version} />
            )}
            <TextInput
              defaultValue={values.title}
              error={fieldErrors.title}
              label={<span className="govuk-visually-hidden">{heading}</span>}
              name="title"
            />
            <Button type="submit">Continue</Button>
          </form>
        </PageIntro>
      </GridColumn>
    </GridRow>
  );
}

interface NewTopicPageProps {
  fieldErrors?: TopicFieldErrors | undefined;
  formError?: string | undefined;
  values?: TopicFormValues | undefined;
}

export function NewTopicPage({
  fieldErrors = {},
  formError,
  values = EMPTY_VALUES,
}: NewTopicPageProps) {
  return (
    <TopicNameForm
      fieldErrors={fieldErrors}
      formError={formError}
      heading={NEW_TOPIC_HEADING}
      values={values}
    />
  );
}

interface RenameTopicPageProps {
  fieldErrors?: TopicFieldErrors | undefined;
  formError?: string | undefined;
  topic: TopicAdminDetail;
  /** What was typed into a rejected rename, in place of the stored name. */
  values?: TopicFormValues | undefined;
  /** The version a rejected rename answered with, in place of the one the page loaded. */
  version?: string | undefined;
}

export function RenameTopicPage({
  fieldErrors = {},
  formError,
  topic,
  values,
  version,
}: RenameTopicPageProps) {
  return (
    <TopicNameForm
      fieldErrors={fieldErrors}
      formError={formError}
      heading={RENAME_TOPIC_HEADING}
      values={values ?? { title: topic.title }}
      version={version ?? topic.version}
    />
  );
}

export function DeleteTopicPage({ topic }: { topic: TopicAdminDetailWithLinkCount }) {
  if (topic.linkedIndicatorCount > 0) {
    return (
      <PageIntro title="Delete topic">
        <p className="govuk-body">
          You cannot delete <strong>{topic.title}</strong> because{' '}
          {indicatorsLinked(topic.linkedIndicatorCount)} to it.
        </p>
        <p className="govuk-body">
          <A href={topicOverviewPath(topic.id)}>Return to topic</A>
        </p>
      </PageIntro>
    );
  }

  return (
    <PageIntro title="Delete topic">
      <p className="govuk-body">
        Are you sure you want to delete <strong>{topic.title}</strong>? This cannot be undone.
      </p>
      {/* Plain form so it works without JavaScript; the POST is the confirmation. */}
      <form method="post">
        <Button classModifiers="warning" type="submit">
          Delete topic
        </Button>
      </form>
      <p className="govuk-body">
        <A href={topicOverviewPath(topic.id)}>Cancel</A>
      </p>
    </PageIntro>
  );
}

interface NewSubtopicPageProps {
  fieldErrors?: TopicFieldErrors | undefined;
  formError?: string | undefined;
  values?: TopicFormValues | undefined;
}

export function NewSubtopicPage({
  fieldErrors = {},
  formError,
  values = EMPTY_VALUES,
}: NewSubtopicPageProps) {
  return (
    <TopicNameForm
      fieldErrors={fieldErrors}
      formError={formError}
      heading={NEW_SUBTOPIC_HEADING}
      values={values}
    />
  );
}

interface RenameSubtopicPageProps {
  fieldErrors?: TopicFieldErrors | undefined;
  formError?: string | undefined;
  subtopic: SubtopicAdmin;
  /** What was typed into a rejected rename, in place of the stored name. */
  values?: TopicFormValues | undefined;
  /** The version a rejected rename answered with, in place of the one the page loaded. */
  version?: string | undefined;
}

export function RenameSubtopicPage({
  fieldErrors = {},
  formError,
  subtopic,
  values,
  version,
}: RenameSubtopicPageProps) {
  return (
    <TopicNameForm
      fieldErrors={fieldErrors}
      formError={formError}
      heading={RENAME_SUBTOPIC_HEADING}
      values={values ?? { title: subtopic.title }}
      version={version ?? subtopic.version}
    />
  );
}

/** The remove page's question, which is its h1 and the radios' legend. */
function removeSubtopicQuestion(subtopic: { title: string }): string {
  return `Are you sure you want to remove the sub-topic '${subtopic.title}'?`;
}

export function RemoveSubtopicPage({
  subtopic,
  error,
}: Pick<SubtopicPageData, 'subtopic'> & { error?: string | undefined }) {
  const question = removeSubtopicQuestion(subtopic);
  const errors: FieldError[] =
    error === undefined
      ? []
      : [{ name: REMOVE_SUBTOPIC_FIELD, message: error, id: firstRadioId(REMOVE_SUBTOPIC_FIELD) }];

  return (
    <GridRow>
      <GridColumn width="two-thirds">
        <DocumentTitle hasErrors={errors.length > 0} pageTitle={question} />
        <ErrorSummary errors={errors} />
        {/* A plain form, so it works without JavaScript. */}
        <form method="post">
          <Radios
            error={error}
            label={question}
            labelClassModifiers="xl"
            labelHeading="h1"
            name={REMOVE_SUBTOPIC_FIELD}
            options={[
              { value: 'yes', label: 'Yes, remove' },
              { value: 'no', label: 'No, do not remove' },
            ]}
          />
          <Button type="submit">Continue</Button>
        </form>
      </GridColumn>
    </GridRow>
  );
}
