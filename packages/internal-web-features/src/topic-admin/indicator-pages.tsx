import type { TopicTaggedIndicator } from '@fphd/internal-api-features/contract';
import {
  A,
  Button,
  DocumentTitle,
  ErrorSummary,
  type FieldError,
  firstRadioId,
  GridColumn,
  GridRow,
  Input,
  Label,
  Radios,
  Select,
  SelectAutocomplete,
  Table,
} from '@fphd/ui';
import { Fragment } from 'react';

import { addIntent, focusesPicker, type ListFocus, removeIntent } from '../list-form.ts';
import {
  HIGHLIGHT_CHANGE_FIELD,
  HIGHLIGHT_FIELD,
  type TaggedIndicatorPageData,
  type TagIndicatorsPageData,
  UNTAG_FIELD,
} from './indicator-loader.ts';
import { INDICATOR_SEARCH_PARAM } from './loader.ts';
import {
  highlightIndicatorPath,
  tagIndicatorsPath,
  topicOverviewPath,
  untagIndicatorPath,
} from './paths.ts';
import {
  indicatorsOffered,
  NO_SUBTOPIC,
  TAGGED_INDICATOR_FIELD,
  TAGGED_SUBTOPIC_FIELD,
  type TagIndicatorsField,
  tagsOffered,
} from './tag-form.ts';

const SEARCH_LABEL = 'Search indicators by name';

/**
 * The search on the Indicators tab: a GET form back to the overview, which sends the tab with it
 * so the results open on this tab.
 */
function IndicatorSearch({ topicId, search }: { topicId: string; search: string }) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Explicit landmark supports browsers predating the search element.
    <search role="search" className="govuk-!-margin-bottom-6">
      <form action={topicOverviewPath(topicId)} className="fphd-inline-search" method="get">
        <input name="tab" type="hidden" value="indicators" />
        <Label className="govuk-visually-hidden" htmlFor="topic-indicator-search">
          {SEARCH_LABEL}
        </Label>
        <Input
          autoComplete="off"
          className="fphd-inline-search__input"
          defaultValue={search}
          id="topic-indicator-search"
          // Replaced for each search, so its value follows the address after navigation.
          key={search}
          maxLength={200}
          name={INDICATOR_SEARCH_PARAM}
          placeholder={SEARCH_LABEL}
          type="search"
        />
        <Button className="govuk-!-margin-bottom-0" type="submit">
          Search
        </Button>
      </form>
    </search>
  );
}

/**
 * The overview's Indicators tab: a link to tag more, then the indicators tagged to the topic,
 * highlighted ones first, each with links to highlight or unhighlight it and to untag it. A search
 * narrows the table.
 */
export function IndicatorsTab({
  topicId,
  indicators,
  taggedCount,
  search,
}: {
  topicId: string;
  indicators: readonly TopicTaggedIndicator[];
  taggedCount: number;
  search: string;
}) {
  return (
    <>
      <h2 className="govuk-heading-m">Indicators</h2>
      <p className="govuk-body">
        <A href={tagIndicatorsPath(topicId)}>Tag indicators</A>
      </p>
      {taggedCount === 0 ? (
        <p className="govuk-body">No indicators tagged to this topic yet</p>
      ) : (
        <>
          <IndicatorSearch search={search} topicId={topicId} />
          {indicators.length === 0 ? (
            <p className="govuk-body">No indicators match your search</p>
          ) : (
            <Table
              aria-label="Indicators tagged to this topic, highlighted first, then by name"
              headings={{ name: 'Indicator', highlighted: 'Highlighted', actions: 'Actions' }}
              keys={['name', 'highlighted', 'actions']}
              data={indicators.map(({ id, name, highlighted }) => ({
                name,
                highlighted: highlighted ? 'Yes' : 'No',
                actions: (
                  <>
                    <A href={highlightIndicatorPath(topicId, id)}>
                      {highlighted ? 'Unhighlight ' : 'Highlight '}
                      <span className="govuk-visually-hidden">{name}</span>
                    </A>{' '}
                    |{' '}
                    <A href={untagIndicatorPath(topicId, id)}>
                      {'Untag '}
                      <span className="govuk-visually-hidden">{name}</span>
                    </A>
                  </>
                ),
              }))}
            />
          )}
        </>
      )}
    </>
  );
}

/** The tag page's question, which is its h1 and its title. */
export function tagIndicatorsHeading(data?: { topic: { title: string } }): string {
  return data === undefined
    ? 'Select indicators to tag'
    : `Select indicators to tag to '${data.topic.title}'`;
}

const TAG_FIELDS: readonly TagIndicatorsField[] = ['addIndicator', 'addSubtopic'];

/**
 * The tag page. Each indicator is chosen in a select, under one of the topic's sub-topics or none
 * when it has any, and added to the list with Add indicator. The list travels in hidden fields
 * until Continue tags them all, so the page works without JavaScript.
 */
export function TagIndicatorsPage({
  topic,
  taggable,
  subtopics,
  values,
  fieldErrors = {},
  formError,
  focus,
}: TagIndicatorsPageData & {
  fieldErrors?: Partial<Record<TagIndicatorsField, string>> | undefined;
  formError?: string | undefined;
  /** Set after an Add or a Remove, which puts focus back on the indicator select. */
  focus?: ListFocus | undefined;
}) {
  const heading = tagIndicatorsHeading({ topic });
  const tags = tagsOffered(values.tags, { taggable, subtopics });
  const pickerKey = tags
    .map(({ indicatorId, subtopicId }) => `${indicatorId}:${subtopicId}`)
    .join();
  const nameOf = (indicatorId: string) => taggable.find(({ id }) => id === indicatorId)?.name;
  const subtopicOf = (subtopicId: string | null) =>
    subtopics.find(({ id }) => id === subtopicId)?.title ?? 'No sub-topic';
  const errors: FieldError[] = TAG_FIELDS.flatMap((name) => {
    const message = fieldErrors[name];
    return message === undefined ? [] : [{ name, message }];
  });

  return (
    <GridRow>
      <GridColumn width="two-thirds">
        <DocumentTitle
          hasErrors={errors.length > 0 || formError !== undefined}
          pageTitle={heading}
        />
        <ErrorSummary errors={errors} formError={formError} />
        <h1 className="govuk-heading-xl">{heading}</h1>
        {/* A plain form posting back to its own page, so it works without JavaScript. */}
        <form method="post">
          {/* Enter presses a form's first submit button: this Continue, out of sight and reach. */}
          <Button aria-hidden="true" className="govuk-visually-hidden" tabIndex={-1} type="submit">
            Continue
          </Button>
          {tags.map(({ indicatorId, subtopicId }) => (
            <Fragment key={indicatorId}>
              <input name={TAGGED_INDICATOR_FIELD} type="hidden" value={indicatorId} />
              <input name={TAGGED_SUBTOPIC_FIELD} type="hidden" value={subtopicId ?? ''} />
            </Fragment>
          ))}
          {tags.length === 0 ? null : (
            <Table
              aria-label="Indicators to tag"
              headings={{
                name: 'Indicator',
                ...(subtopics.length === 0 ? {} : { subtopic: 'Sub-topic' }),
                remove: <span className="govuk-visually-hidden">Remove</span>,
              }}
              keys={subtopics.length === 0 ? ['name', 'remove'] : ['name', 'subtopic', 'remove']}
              data={tags.map(({ indicatorId, subtopicId }, index) => ({
                name: nameOf(indicatorId),
                subtopic: subtopicOf(subtopicId),
                remove: (
                  <Button
                    classModifiers="secondary"
                    className="govuk-!-margin-bottom-0"
                    name="intent"
                    value={removeIntent(index)}
                  >
                    {'Remove '}
                    <span className="govuk-visually-hidden">{nameOf(indicatorId)}</span>
                  </Button>
                ),
              }))}
            />
          )}
          <SelectAutocomplete
            autoFocus={focusesPicker(focus)}
            defaultValue={values.addIndicator}
            // Remounted when the list changes, so after an Add or Remove the picker starts empty
            // instead of still showing the choice it last sent.
            key={`indicator ${pickerKey}`}
            error={fieldErrors.addIndicator}
            label="Add an indicator"
            labelHeading="h2"
            name="addIndicator"
            options={[
              { label: 'Select an indicator', value: '' },
              ...indicatorsOffered(taggable, tags).map(({ id, name }) => ({
                label: name,
                value: id,
              })),
            ]}
          />
          {subtopics.length === 0 ? null : (
            <Select
              defaultValue={values.addSubtopic}
              key={`subtopic ${pickerKey}`}
              error={fieldErrors.addSubtopic}
              label="Select a sub-topic"
              labelHeading="h2"
              name="addSubtopic"
              options={[
                { label: 'Select a sub-topic', value: '' },
                { label: 'No sub-topic', value: NO_SUBTOPIC },
                ...subtopics.map(({ id, title }) => ({ label: title, value: id })),
              ]}
            />
          )}
          <Button classModifiers="secondary" name="intent" value={addIntent()}>
            Add indicator
          </Button>
          <div>
            <Button type="submit">Continue</Button>
          </div>
        </form>
      </GridColumn>
    </GridRow>
  );
}

/** The untag page's question, which is its h1 and the radios' legend. */
function untagIndicatorQuestion(indicator: { name: string }): string {
  return `Do you want to untag '${indicator.name}' from this topic?`;
}

export function UntagIndicatorPage({
  indicator,
  error,
}: Pick<TaggedIndicatorPageData, 'indicator'> & { error?: string | undefined }) {
  const question = untagIndicatorQuestion(indicator);
  const errors: FieldError[] =
    error === undefined
      ? []
      : [{ name: UNTAG_FIELD, message: error, id: firstRadioId(UNTAG_FIELD) }];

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
            name={UNTAG_FIELD}
            options={[
              { value: 'yes', label: 'Yes' },
              { value: 'no', label: 'No' },
            ]}
          />
          <Button type="submit">Continue</Button>
        </form>
      </GridColumn>
    </GridRow>
  );
}

/** The highlight page's question, which is its h1 and the radios' legend. */
function highlightIndicatorQuestion(indicator: { name: string; highlighted: boolean }): string {
  return `Do you want to ${indicator.highlighted ? 'unhighlight' : 'highlight'} '${indicator.name}'?`;
}

/**
 * Asks whether to highlight the indicator on the topic's page, or to stop highlighting one that
 * is, with Yes and No.
 */
export function HighlightIndicatorPage({
  indicator,
  error,
}: Pick<TaggedIndicatorPageData, 'indicator'> & { error?: string | undefined }) {
  const question = highlightIndicatorQuestion(indicator);
  const errors: FieldError[] =
    error === undefined
      ? []
      : [{ name: HIGHLIGHT_FIELD, message: error, id: firstRadioId(HIGHLIGHT_FIELD) }];

  return (
    <GridRow>
      <GridColumn width="two-thirds">
        <DocumentTitle hasErrors={errors.length > 0} pageTitle={question} />
        <ErrorSummary errors={errors} />
        {/* A plain form, so it works without JavaScript. */}
        <form method="post">
          <input
            name={HIGHLIGHT_CHANGE_FIELD}
            type="hidden"
            value={indicator.highlighted ? 'unhighlight' : 'highlight'}
          />
          <Radios
            error={error}
            label={question}
            labelClassModifiers="xl"
            labelHeading="h1"
            name={HIGHLIGHT_FIELD}
            options={[
              { value: 'yes', label: 'Yes' },
              { value: 'no', label: 'No' },
            ]}
          />
          <Button type="submit">Continue</Button>
        </form>
      </GridColumn>
    </GridRow>
  );
}
