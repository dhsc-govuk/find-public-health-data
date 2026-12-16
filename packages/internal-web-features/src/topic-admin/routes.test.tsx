// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { SHOWN_VERSION } from '../testing.ts';
import { handle as editPageContentHandle } from './edit-page-content-route.tsx';
import { handle as highlightIndicatorHandle } from './highlight-indicator-route.tsx';
import type { TopicAdminDetail } from './loader.ts';
import { handle as newSubtopicHandle } from './new-subtopic-route.tsx';
import { handle as overviewHandle, meta as overviewMeta } from './overview-route.tsx';
import { handle as removeSubtopicHandle } from './remove-subtopic-route.tsx';
import { handle as renameHandle } from './rename-route.tsx';
import { handle as renameSubtopicHandle } from './rename-subtopic-route.tsx';
import { handle as retireHandle } from './retire-route.tsx';
import { handle as tagIndicatorsHandle } from './tag-indicators-route.tsx';
import { handle as unretireHandle } from './unretire-route.tsx';
import { handle as untagIndicatorHandle } from './untag-indicator-route.tsx';

const topic: TopicAdminDetail = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b',
  slug: 'smoking',
  createdAt: '2026-08-01T09:30:00.000Z',
  title: 'Smoking',
  status: 'live',
  lastEditedBy: 'Alex Morgan',
  updatedAt: '2026-09-01T09:30:00.000Z',
  version: SHOWN_VERSION,
};

const subtopic = {
  id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5c',
  slug: 'quitting',
  title: 'Quitting',
  version: SHOWN_VERSION,
};

describe('the topic admin routes', () => {
  it('titles the overview after the topic, or plainly when it could not load', () => {
    const meta = overviewMeta as (args: { loaderData: unknown }) => { title: string }[];

    expect(meta({ loaderData: { topic } })[0]?.title).toMatch(/^Smoking - /);
    expect(meta({ loaderData: undefined })[0]?.title).toMatch(/^Topic - /);
  });

  it('links back to the topics from above the overview', () => {
    expect(overviewHandle).toEqual({ backHref: '/manage/topics', backText: 'Back to topics' });
  });

  it.each([
    ['rename form', renameHandle],
    ['retire question', retireHandle],
    ['unretire question', unretireHandle],
  ])('links back to the topic from above the %s', (_page, handle) => {
    if (typeof handle.backHref !== 'function') throw new Error('back link needs the loader');

    expect(handle.backHref({ topic })).toBe(`/manage/topics/${topic.id}`);
  });

  it.each([
    ['add a sub-topic form', newSubtopicHandle],
    ['sub-topic rename form', renameSubtopicHandle],
    ['sub-topic remove question', removeSubtopicHandle],
  ])("links back to the topic's sub-topics from above the %s", (_page, handle) => {
    if (typeof handle.backHref !== 'function') throw new Error('back link needs the loader');

    expect(handle.backHref({ topic, subtopic } as never)).toBe(
      `/manage/topics/${topic.id}?tab=subtopics`,
    );
  });

  it.each([
    ['tag indicators page', tagIndicatorsHandle],
    ['untag question', untagIndicatorHandle],
    ['highlight question', highlightIndicatorHandle],
  ])("links back to the topic's indicators from above the %s", (_page, handle) => {
    if (typeof handle.backHref !== 'function') throw new Error('back link needs the loader');

    expect(handle.backHref({ topic } as never)).toBe(`/manage/topics/${topic.id}?tab=indicators`);
  });

  it("links back to the topic's page content from above a field's edit page", () => {
    const handle = editPageContentHandle;
    if (typeof handle.backHref !== 'function') throw new Error('back link needs the loader');

    expect(handle.backHref({ topic } as never)).toBe(`/manage/topics/${topic.id}?tab=page-content`);
  });
});
