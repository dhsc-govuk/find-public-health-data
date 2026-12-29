import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient, type FakeApiClient, refused } from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { removeIntent } from '../form/list-form.ts';
import { SAVED_VERSION, SHOWN_VERSION } from '../testing.ts';
import { loadResearchLinks, submitResearchLinks } from './loader.ts';

const id = '00000000-0000-7000-8000-000000000001';
const sectionPath = `/api/internal/indicators/${id}/research-and-statistics-links`;
const pagePath = `https://internal.test/publish/indicators/${id}/research-and-statistics-links`;

const july = {
  url: 'https://www.gov.uk/government/statistics/profile-update-july-2026',
  linkText: 'Profile update: July 2026',
  addedInVersionId: '01a0d858-9885-764e-8d53-6826aec67010',
  publishedAt: '2026-07-10T09:30:00.000Z',
};
const october = {
  url: 'https://www.gov.uk/government/statistics/profile-update-october-2026',
  linkText: 'Profile update: October 2026',
  addedInVersionId: '01a0d858-9885-764e-8d53-6826aec67011',
  publishedAt: '2026-10-09T09:30:00.000Z',
};

const unanswered = {
  hasResearchLink: null,
  researchLinkUrl: null,
  researchLinkText: null,
  earlierResearchLinks: [],
};

function context(api: FakeApiClient) {
  const provider = new RouterContextProvider();
  provider.set(apiContext, api);
  return provider;
}

function saves(api: FakeApiClient) {
  return api.calls.filter(({ method }) => method === 'PUT');
}

function saving() {
  return createFakeApiClient({
    [`PUT ${sectionPath}`]: { answers: unanswered, version: SAVED_VERSION },
  });
}

/** The earlier links as the form's hidden fields carry them. */
function earlierFields(links: (typeof july)[]) {
  return Object.fromEntries(
    links.flatMap((link, index) =>
      Object.entries(link).map(([part, value]) => [
        `earlierResearchLinks[${index}].${part}`,
        value,
      ]),
    ),
  );
}

function submit(fields: Record<string, string>, api: FakeApiClient) {
  return submitResearchLinks({
    context: context(api),
    params: { id },
    request: new Request(pagePath, {
      method: 'POST',
      body: new URLSearchParams({ ...fields, version: SHOWN_VERSION }),
    }),
  } as never);
}

function isRedirectToTaskList(outcome: unknown) {
  return (
    outcome instanceof Response &&
    outcome.status === 302 &&
    outcome.headers.get('location') === `/publish/indicators/${id}/task-list`
  );
}

describe('loadResearchLinks', () => {
  it("fills the form with the draft's link and the links earlier versions added", async () => {
    const api = createFakeApiClient({
      [`GET ${sectionPath}`]: {
        answers: { ...unanswered, earlierResearchLinks: [october, july] },
        version: SHOWN_VERSION,
      },
    });

    await expect(
      loadResearchLinks({
        context: context(api),
        params: { id },
        request: new Request(pagePath),
      } as never),
    ).resolves.toEqual({
      id,
      values: {
        hasResearchLink: '',
        researchLinkUrl: '',
        researchLinkText: '',
        earlierResearchLinks: [october, july],
      },
      version: SHOWN_VERSION,
    });
  });
});

describe('submitResearchLinks', () => {
  it('takes out the earlier link whose Remove was selected, saving nothing', async () => {
    const api = saving();

    const outcome = await submit(
      { intent: removeIntent(0), hasResearchLink: 'no', ...earlierFields([october, july]) },
      api,
    );

    expect(outcome).toMatchObject({
      values: { hasResearchLink: 'no', earlierResearchLinks: [july] },
      fieldErrors: {},
      focus: expect.anything(),
    });
    expect(saves(api)).toEqual([]);
  });

  it('saves a new link and the earlier links kept, then returns to the task list', async () => {
    const api = saving();

    const outcome = await submit(
      {
        hasResearchLink: 'yes',
        researchLinkUrl: ' https://www.gov.uk/government/statistics/profile-update-january-2027 ',
        researchLinkText: 'Profile update: January 2027',
        ...earlierFields([july]),
      },
      api,
    );

    expect(outcome).toSatisfy(isRedirectToTaskList);
    expect(saves(api)[0]?.body).toEqual({
      answers: {
        hasResearchLink: 'yes',
        researchLinkUrl: 'https://www.gov.uk/government/statistics/profile-update-january-2027',
        researchLinkText: 'Profile update: January 2027',
        earlierResearchLinks: [july],
      },
      version: SHOWN_VERSION,
    });
  });

  it('asks for the URL and link text with a Yes, without asking the API', async () => {
    const api = saving();

    const outcome = await submit({ hasResearchLink: 'yes' }, api);

    expect(outcome).toMatchObject({
      fieldErrors: { researchLinkUrl: 'Enter the URL', researchLinkText: 'Enter the link text' },
    });
    expect(saves(api)).toEqual([]);
  });

  it("shows the API's refusal when a new indicator's draft leaves the question unanswered", async () => {
    const api = createFakeApiClient({
      [`PUT ${sectionPath}`]: refused(400, {
        error: 'validation_failed',
        fieldErrors: {
          hasResearchLink: 'Select whether you have a GOV.UK research and statistics link to add',
        },
      }),
    });

    const outcome = await submit({}, api);

    expect(outcome).toMatchObject({
      fieldErrors: {
        hasResearchLink: 'Select whether you have a GOV.UK research and statistics link to add',
      },
    });
  });
});
