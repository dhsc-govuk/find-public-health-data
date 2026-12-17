import { describe, expect, it } from 'vitest';

import { publishingDate } from './publishing-date.ts';

const DRAFT_DATE = '2027-01-11T00:00:00.000Z';
const PUBLISHED = '2026-05-14T09:30:00.000Z';

const none = {
  draftStatus: null,
  draftScheduledPublishAt: null,
  draftFastTracked: false,
  publishedAt: null,
} as const;

describe('publishingDate', () => {
  it('shows a published indicator with no draft by when it was published', () => {
    expect(publishingDate({ ...none, publishedAt: PUBLISHED })).toEqual({
      date: PUBLISHED,
      note: null,
    });
  });

  it("shows a scheduled draft's date as scheduled", () => {
    expect(
      publishingDate({
        ...none,
        draftStatus: 'scheduled',
        draftScheduledPublishAt: DRAFT_DATE,
        publishedAt: PUBLISHED,
      }),
    ).toEqual({ date: DRAFT_DATE, note: 'scheduled' });
  });

  it('leaves fast-tracked off a scheduled date', () => {
    expect(
      publishingDate({
        ...none,
        draftStatus: 'scheduled',
        draftScheduledPublishAt: DRAFT_DATE,
        draftFastTracked: true,
      }),
    ).toEqual({ date: DRAFT_DATE, note: 'scheduled' });
  });

  it("shows any other draft's date as proposed", () => {
    expect(
      publishingDate({ ...none, draftStatus: 'draft', draftScheduledPublishAt: DRAFT_DATE }),
    ).toEqual({ date: DRAFT_DATE, note: 'proposed' });
  });

  it('says when a proposed date is fast-tracked', () => {
    expect(
      publishingDate({
        ...none,
        draftStatus: 'draft',
        draftScheduledPublishAt: DRAFT_DATE,
        draftFastTracked: true,
      }),
    ).toEqual({ date: DRAFT_DATE, note: 'proposed, fast-tracked' });
  });

  it('shows an update with no date yet by when the indicator was last published', () => {
    expect(publishingDate({ ...none, draftStatus: 'draft', publishedAt: PUBLISHED })).toEqual({
      date: PUBLISHED,
      note: null,
    });
  });

  it('has no date for a new indicator before one is entered', () => {
    expect(publishingDate({ ...none, draftStatus: 'draft' })).toBeNull();
  });
});
