import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient, type FakeApiClient, refused } from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { flashedResponse, redirectWithFlash, withFlashStorage } from '../flash.testing.ts';
import { NO_PAGE_CONTENT, SHOWN_VERSION } from '../testing.ts';
import {
  loadTopicContentToEdit,
  saveTopicContent,
  TOPIC_CONTENT_CHANGED,
} from './content-loader.ts';
import { pageContentRows } from './page-content-rows.ts';

const TOPIC_ID = '00000000-0000-7000-8000-000000000001';
const TOPIC = `/api/internal/topics/${TOPIC_ID}` as const;
const PAGE = `https://internal.test/manage/topics/${TOPIC_ID}/page-content/reports`;
const TAB = `/manage/topics/${TOPIC_ID}?tab=page-content`;
const REPORTS = `${TOPIC}/content/reports` as const;

const overview = {
  id: TOPIC_ID,
  slug: 'air-quality',
  title: 'Air quality',
  status: 'live',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  lastEditedBy: 'Alex Morgan',
  version: SHOWN_VERSION,
  subtopics: [],
  pageContent: NO_PAGE_CONTENT.map((item) =>
    item.field === 'reports' ? { ...item, text: '- [A report](https://example.com)' } : item,
  ),
};

async function respond(
  handler: (args: never) => Promise<unknown>,
  api: FakeApiClient,
  request: Request,
  params: Record<string, string> = { id: TOPIC_ID, field: 'reports' },
) {
  const context = withFlashStorage(new RouterContextProvider());
  context.set(apiContext, api);
  let outcome: unknown;
  const response = await flashedResponse(context, request, async () => {
    outcome = await handler({ context, params, request } as never);
    return outcome;
  });
  return { outcome, response };
}

function post(content: string, version = SHOWN_VERSION): Request {
  return new Request(PAGE, { method: 'POST', body: new URLSearchParams({ content, version }) });
}

describe('pageContentRows', () => {
  it('labels each field and renders its markdown, or nothing for a field with none', () => {
    const rows = pageContentRows(overview.pageContent);

    expect(rows.map(({ label }) => label)).toEqual([
      'Overview summary',
      'Official statistics releases',
      'Reports',
      'Regional and local information',
      'Other information',
    ]);
    expect(rows[0]?.html).toBeNull();
    expect(rows[2]?.html?.markdownHtml).toBe(
      '<ul class="govuk-body govuk-list govuk-list--bullet">\n<li><a href="https://example.com" class="govuk-link">A report</a></li>\n</ul>',
    );
  });
});

describe('loadTopicContentToEdit', () => {
  it('reads the field from the topic, with the version its form sends back', async () => {
    const api = createFakeApiClient({ [`GET ${TOPIC}`]: overview });

    const { outcome } = await respond(loadTopicContentToEdit, api, new Request(PAGE));

    expect(outcome).toEqual({
      topic: { id: TOPIC_ID, title: 'Air quality' },
      field: 'reports',
      label: 'Reports',
      text: '- [A report](https://example.com)',
      version: SHOWN_VERSION,
    });
  });

  it.each([
    ['a field the topic does not have', { id: TOPIC_ID, field: 'description' }],
    ['a topic id that is not one', { id: 'not-a-uuid', field: 'reports' }],
  ])('answers %s with a 404 rather than calling the API', async (_case, params) => {
    const { response } = await respond(
      loadTopicContentToEdit,
      createFakeApiClient(),
      new Request(PAGE),
      params,
    );

    expect(response.status).toBe(404);
  });
});

describe('saveTopicContent', () => {
  it('puts the trimmed text with the version the page was shown, then returns to the tab', async () => {
    const api = createFakeApiClient({ [`PUT ${REPORTS}`]: { changed: true } });

    const { response } = await respond(saveTopicContent, api, post('  A report.\r\n'));

    expect(api.calls[0]?.body).toEqual({ content: 'A report.', version: SHOWN_VERSION });
    expect(await redirectWithFlash(response)).toEqual({
      status: 302,
      location: TAB,
      flash: 'page-content-updated',
    });
  });

  it('says no changes were made when the text matched', async () => {
    const api = createFakeApiClient({ [`PUT ${REPORTS}`]: { changed: false } });

    const { response } = await respond(saveTopicContent, api, post(''));

    expect((await redirectWithFlash(response)).flash).toBe('topic-unchanged');
  });

  it('keeps what was typed and names the field when the text is too long', async () => {
    const api = createFakeApiClient();
    const typed = 'a'.repeat(10_001);

    const { outcome } = await respond(saveTopicContent, api, post(typed));

    expect(outcome).toEqual({
      content: typed,
      fieldErrors: { content: 'Reports must be 10,000 characters or fewer' },
      version: SHOWN_VERSION,
    });
    expect(api.calls).toEqual([]);
  });

  it('keeps what was typed when the field changed since, to save against its version now', async () => {
    const version = 'b'.repeat(64);
    const api = createFakeApiClient({
      [`PUT ${REPORTS}`]: refused(409, { error: 'changed', version }),
    });

    const { outcome } = await respond(saveTopicContent, api, post('My report'));

    expect(outcome).toEqual({
      content: 'My report',
      fieldErrors: {},
      formError: TOPIC_CONTENT_CHANGED,
      version,
    });
  });

  it('answers a field the topic does not have with a 404', async () => {
    const { response } = await respond(saveTopicContent, createFakeApiClient(), post('Text'), {
      id: TOPIC_ID,
      field: 'description',
    });

    expect(response.status).toBe(404);
  });
});
