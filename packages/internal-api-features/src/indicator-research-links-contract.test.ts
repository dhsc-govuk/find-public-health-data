import { describe, expect, it } from 'vitest';

import {
  isWebUrl,
  RESEARCH_LINK_ALREADY_KEPT,
  RESEARCH_LINK_URL_SCHEME,
  researchLinksSection,
  researchLinksSectionFor,
  SELECT_RESEARCH_LINK,
} from './indicator-research-links-contract.ts';

const earlier = {
  url: 'https://www.gov.uk/government/statistics/profile-update-july-2026',
  linkText: 'Profile update: July 2026',
  addedInVersionId: '01a0d858-9885-764e-8d53-6826aec67010',
  publishedAt: '2026-07-10T09:30:00.000Z',
};

const blank = {
  hasResearchLink: '',
  researchLinkUrl: '',
  researchLinkText: '',
  earlierResearchLinks: [],
};

/** The message the schema gives for each field it refuses. */
function refusals(schema: typeof researchLinksSection.schema, answers: object) {
  const result = schema.safeParse(answers);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map(({ path, message }) => [path[0], message]));
}

describe('isWebUrl', () => {
  it.each([
    'https://www.gov.uk/government/statistics/profile-update',
    'http://example.com/release',
  ])('accepts %s', (url) => {
    expect(isWebUrl(url)).toBe(true);
  });

  it.each([
    'www.gov.uk/government/statistics',
    'javascript:alert(1)',
    'ftp://example.com/release',
    'https:example.com/release',
    'https:/www.gov.uk/government/statistics',
    'mailto:someone@example.com',
    'not a url',
  ])('refuses %s', (url) => {
    expect(isWebUrl(url)).toBe(false);
  });
});

describe('researchLinksSectionFor', () => {
  it('requires a new indicator to say whether it has a link', () => {
    expect(refusals(researchLinksSectionFor(false).schema, blank)).toEqual({
      hasResearchLink: SELECT_RESEARCH_LINK,
    });
  });

  it('lets an update leave the question unanswered and keep its earlier links', () => {
    const answers = { ...blank, earlierResearchLinks: [earlier] };

    expect(researchLinksSectionFor(true).schema.parse(answers)).toEqual(answers);
  });

  it('asks for the URL and the link text with a Yes', () => {
    expect(
      refusals(researchLinksSectionFor(true).schema, { ...blank, hasResearchLink: 'yes' }),
    ).toEqual({ researchLinkUrl: 'Enter the URL', researchLinkText: 'Enter the link text' });
  });

  it('refuses a URL that does not start with http:// or https://', () => {
    expect(
      refusals(researchLinksSectionFor(false).schema, {
        ...blank,
        hasResearchLink: 'yes',
        researchLinkUrl: 'www.gov.uk/government/statistics',
        researchLinkText: 'Profile update',
      }),
    ).toEqual({ researchLinkUrl: RESEARCH_LINK_URL_SCHEME });
  });

  it('refuses a new link with the URL and link text of an earlier link the update keeps, ignoring spaces at the ends', () => {
    expect(
      refusals(researchLinksSectionFor(true).schema, {
        ...blank,
        hasResearchLink: 'yes',
        researchLinkUrl: ` ${earlier.url} `,
        researchLinkText: `${earlier.linkText} `,
        earlierResearchLinks: [earlier],
      }),
    ).toEqual({ researchLinkUrl: RESEARCH_LINK_ALREADY_KEPT });
  });

  it('accepts a new link that shares only its URL or its link text with an earlier link', () => {
    const schema = researchLinksSectionFor(true).schema;
    const withLink = (researchLinkUrl: string, researchLinkText: string) => ({
      ...blank,
      hasResearchLink: 'yes',
      researchLinkUrl,
      researchLinkText,
      earlierResearchLinks: [earlier],
    });

    expect(refusals(schema, withLink(earlier.url, 'Profile update: corrected'))).toEqual({});
    expect(refusals(schema, withLink('https://www.gov.uk/elsewhere', earlier.linkText))).toEqual(
      {},
    );
  });

  it('accepts a new link matching an earlier link the update removed', () => {
    expect(
      refusals(researchLinksSectionFor(true).schema, {
        ...blank,
        hasResearchLink: 'yes',
        researchLinkUrl: earlier.url,
        researchLinkText: earlier.linkText,
      }),
    ).toEqual({});
  });

  it('accepts a No with nothing else', () => {
    expect(
      researchLinksSectionFor(false).schema.safeParse({ ...blank, hasResearchLink: 'no' }).success,
    ).toBe(true);
  });
});

describe('researchLinksSection.formValues', () => {
  it('shows an unanswered draft as a blank form', () => {
    expect(
      researchLinksSection.formValues({
        hasResearchLink: null,
        researchLinkUrl: null,
        researchLinkText: null,
        earlierResearchLinks: [earlier],
      }),
    ).toEqual({ ...blank, earlierResearchLinks: [earlier] });
  });
});
