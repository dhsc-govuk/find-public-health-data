import {
  EARLIER_RESEARCH_LINK_PARTS,
  type EarlierResearchLinkFormValues,
  earlierResearchLinkFieldName,
  isWebUrl,
  type ResearchLinksField,
  type ResearchLinksFormValues,
} from '@fphd/internal-api-features/contract';
import { Button, firstRadioId, formatDate, Radios, TextInput } from '@fphd/ui';

import { focusesItem, type ListFocus, removeIntent } from '../form/list-form.ts';
import { IndicatorSectionForm, type SectionPageProps } from '../form/question-form.tsx';

const RESEARCH_LINKS_TITLE = 'Do you have a GOV.UK research and statistics link to add?';

/** The Previous links heading, which an error about the earlier links points to. */
const PREVIOUS_LINKS_ID = 'previous-links';

/** Every field in the order the page asks them, which the error summary follows. */
const PAGE_FIELDS: readonly ResearchLinksField[] = [
  'earlierResearchLinks',
  'hasResearchLink',
  'researchLinkUrl',
  'researchLinkText',
];

/**
 * Lists the links that earlier versions added. Each link shows the date its version was published
 * and has a Remove button. Hidden fields carry the links that are kept until Continue saves them.
 * After a Remove, focus moves to the Remove button of the link before the one removed.
 */
function EarlierLinks({
  focus,
  links,
}: {
  focus: ListFocus<string> | undefined;
  links: readonly EarlierResearchLinkFormValues[];
}) {
  if (links.length === 0) return null;

  return (
    <>
      <h2 className="govuk-heading-m" id={PREVIOUS_LINKS_ID} tabIndex={-1}>
        Previous links
      </h2>
      <ul className="fphd-added-list govuk-!-margin-bottom-6">
        {links.map((link, index) => (
          // Two links can read the same, so the key is the position.
          <li className="fphd-added-list__item" key={index}>
            {EARLIER_RESEARCH_LINK_PARTS.map((part) => (
              <input
                key={part}
                name={earlierResearchLinkFieldName(index, part)}
                type="hidden"
                value={link[part]}
              />
            ))}
            <span>
              {link.publishedAt === '' ? null : (
                <span className="govuk-!-margin-right-2">
                  {formatDate(link.publishedAt, 'long')}
                </span>
              )}
              {/* The links come back from the form when the page re-renders, so a URL is checked
                  again before it becomes an href. */}
              {isWebUrl(link.url) ? (
                <a className="govuk-link" href={link.url}>
                  {link.linkText}
                </a>
              ) : (
                link.linkText
              )}
            </span>
            <Button
              autoFocus={focusesItem(focus, index)}
              classModifiers="secondary"
              className="govuk-!-margin-bottom-0"
              name="intent"
              value={removeIntent(index)}
            >
              {'Remove '}
              <span className="govuk-visually-hidden">{link.linkText}</span>
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

// The question is the page's h1. The radios' legend repeats it for screen readers only, so the
// earlier links can sit between the two.
export function ResearchLinksPage(
  form: SectionPageProps<ResearchLinksField, ResearchLinksFormValues>,
) {
  const { fieldErrors, focus, values } = form;

  return (
    <IndicatorSectionForm
      continueOnEnter
      fieldIds={{
        earlierResearchLinks: PREVIOUS_LINKS_ID,
        hasResearchLink: firstRadioId('hasResearchLink'),
      }}
      fields={PAGE_FIELDS}
      form={form}
      title={RESEARCH_LINKS_TITLE}
    >
      <EarlierLinks focus={focus} links={values.earlierResearchLinks} />
      <Radios
        defaultValue={values.hasResearchLink}
        error={fieldErrors.hasResearchLink}
        label={<span className="govuk-visually-hidden">{RESEARCH_LINKS_TITLE}</span>}
        name="hasResearchLink"
        options={[
          {
            value: 'yes',
            label: 'Yes',
            // Shown without JavaScript; with it, only while Yes is chosen.
            conditional: (
              <>
                <TextInput
                  autoComplete="off"
                  defaultValue={values.researchLinkUrl}
                  error={fieldErrors.researchLinkUrl}
                  label="Enter URL"
                  name="researchLinkUrl"
                  spellCheck={false}
                />
                <TextInput
                  autoComplete="off"
                  defaultValue={values.researchLinkText}
                  error={fieldErrors.researchLinkText}
                  label="Enter link text"
                  name="researchLinkText"
                />
              </>
            ),
          },
          { value: 'no', label: 'No' },
        ]}
      />
    </IndicatorSectionForm>
  );
}
