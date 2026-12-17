import { z } from '@fphd/config/zod';

import type { IndicatorSection } from './indicator-section-contract.ts';
import { shortText } from './text-contract.ts';

const fields = z.enum([
  'hasResearchLink',
  'researchLinkUrl',
  'researchLinkText',
  'earlierResearchLinks',
]);

export type ResearchLinksField = z.infer<typeof fields>;

/**
 * A link an earlier version added, as the form carries it. An earlier link can only be removed,
 * so its version is sent back to say which stored link it is. When that version was published
 * travels with it for the page to show, and is never saved.
 */
export interface EarlierResearchLinkFormValues {
  url: string;
  linkText: string;
  addedInVersionId: string;
  publishedAt: string;
}

export type EarlierResearchLinkPart = keyof EarlierResearchLinkFormValues;

/** An earlier link's fields, in the order the form carries them. */
export const EARLIER_RESEARCH_LINK_PARTS: readonly EarlierResearchLinkPart[] = [
  'url',
  'linkText',
  'addedInVersionId',
  'publishedAt',
];

/** A field of one earlier link, named as its hidden control is. */
export type EarlierResearchLinkField = `earlierResearchLinks[${number}].${EarlierResearchLinkPart}`;

export function earlierResearchLinkFieldName(
  index: number,
  part: EarlierResearchLinkPart,
): EarlierResearchLinkField {
  return `earlierResearchLinks[${index}].${part}`;
}

/** The answers as the form holds them: the link this version adds, and the earlier ones kept. */
export interface ResearchLinksFormValues {
  hasResearchLink: string;
  researchLinkUrl: string;
  researchLinkText: string;
  earlierResearchLinks: EarlierResearchLinkFormValues[];
}

export const SELECT_RESEARCH_LINK =
  'Select whether you have a GOV.UK research and statistics link to add';

export const RESEARCH_LINK_URL_SCHEME = 'Enter a URL that starts with http:// or https://';

export const RESEARCH_LINK_ALREADY_KEPT = 'Enter a link that is not already in Previous links';

/**
 * Whether the text is a URL a browser opens as a web page, so a link to it is safe to show. The
 * text must spell out `http://` or `https://` itself. The URL parser accepts `https:example.com`
 * and `https:/example.com`, but a browser reads an href like those as a path on this service.
 */
export function isWebUrl(text: string): boolean {
  return /^https?:\/\//i.test(text) && URL.canParse(text);
}

const earlierResearchLink = z.object({
  url: z.string(),
  linkText: z.string(),
  addedInVersionId: z.uuid(),
  publishedAt: z.string(),
});

/**
 * Whether the new link has the same URL and link text as an earlier link the form keeps, compared
 * as the API stores them, trimmed. The check also runs when another answer is refused, so the
 * values may not have been parsed yet.
 */
function repeatsEarlierLink(url: string, linkText: string, earlier: unknown): boolean {
  if (!Array.isArray(earlier)) return false;
  return earlier.some(
    (link: Partial<EarlierResearchLinkFormValues> | null) =>
      String(link?.url ?? '').trim() === String(url).trim() &&
      String(link?.linkText ?? '').trim() === String(linkText).trim(),
  );
}

/**
 * The question may be left unanswered, as it is on an update, where it asks only whether the
 * update adds a link. A new indicator's draft must answer it, which `researchLinksSectionFor`
 * adds. A Yes needs the URL and the link text.
 */
const schema = z
  .object({
    hasResearchLink: z.enum(['', 'yes', 'no'], { error: SELECT_RESEARCH_LINK }),
    researchLinkUrl: shortText('URL'),
    researchLinkText: shortText('Link text'),
    earlierResearchLinks: z.array(earlierResearchLink),
  })
  .superRefine(
    ({ hasResearchLink, researchLinkUrl, researchLinkText, earlierResearchLinks }, ctx) => {
      if (hasResearchLink !== 'yes') return;

      if (researchLinkUrl === '') {
        ctx.addIssue({ code: 'custom', path: ['researchLinkUrl'], message: 'Enter the URL' });
      } else if (!isWebUrl(researchLinkUrl)) {
        ctx.addIssue({
          code: 'custom',
          path: ['researchLinkUrl'],
          message: RESEARCH_LINK_URL_SCHEME,
        });
      } else if (repeatsEarlierLink(researchLinkUrl, researchLinkText, earlierResearchLinks)) {
        ctx.addIssue({
          code: 'custom',
          path: ['researchLinkUrl'],
          message: RESEARCH_LINK_ALREADY_KEPT,
        });
      }

      if (researchLinkText === '') {
        ctx.addIssue({
          code: 'custom',
          path: ['researchLinkText'],
          message: 'Enter the link text',
        });
      }
    },
    // Also beside a refused URL or link text, so every refusal shows at once.
    { when: ({ value }) => typeof value === 'object' && value !== null },
  );

export type ResearchLinks = z.infer<typeof schema>;

/**
 * The draft's answers: whether it adds a link, the link it adds, null without one, and the links
 * earlier versions added, latest first.
 */
export const researchLinksAnswersSchema = z.object({
  hasResearchLink: z.enum(['yes', 'no']).nullable(),
  researchLinkUrl: z.string().nullable(),
  researchLinkText: z.string().nullable(),
  earlierResearchLinks: z.array(
    earlierResearchLink.extend({ publishedAt: z.iso.datetime().nullable() }),
  ),
});

export type ResearchLinksAnswers = z.infer<typeof researchLinksAnswersSchema>;

/** The GOV.UK research and statistics links, latest first, and whether this version adds one. */
export const researchLinksSection: IndicatorSection<
  ResearchLinksField,
  ResearchLinks,
  ResearchLinksFormValues,
  ResearchLinksField,
  ResearchLinksAnswers
> = {
  key: 'research-and-statistics-links',
  fields,
  schema,
  formValues: (answers) => ({
    hasResearchLink: answers.hasResearchLink ?? '',
    researchLinkUrl: answers.researchLinkUrl ?? '',
    researchLinkText: answers.researchLinkText ?? '',
    earlierResearchLinks: answers.earlierResearchLinks.map((link) => ({
      ...link,
      publishedAt: link.publishedAt ?? '',
    })),
  }),
};

/** How an update's History entry names its research link changes: the links added and removed. */
export const RESEARCH_LINK_CHANGE_FIELDS = ['researchLinksAdded', 'researchLinksRemoved'] as const;

export type ResearchLinkChangeField = (typeof RESEARCH_LINK_CHANGE_FIELDS)[number];

/** The section as a draft answers it: a new indicator's must say whether it has a link. */
export function researchLinksSectionFor(isUpdate: boolean): typeof researchLinksSection {
  if (isUpdate) return researchLinksSection;

  return {
    ...researchLinksSection,
    schema: schema.refine(({ hasResearchLink }) => hasResearchLink !== '', {
      path: ['hasResearchLink'],
      message: SELECT_RESEARCH_LINK,
      // Also beside a refused URL or link text, though a blank answer asks for neither.
      when: ({ value }) => typeof value === 'object' && value !== null,
    }),
  };
}
