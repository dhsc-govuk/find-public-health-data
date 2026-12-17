import type { IndicatorAdminListItem } from '@fphd/internal-api-features/contract';

/** A row's publishing date, and what is said after it in brackets, if anything. */
export interface PublishingDate {
  date: string;
  note: 'scheduled' | 'proposed' | 'proposed, fast-tracked' | null;
}

/**
 * The date in a row's Publishing date column. A scheduled draft's date is scheduled. Any other
 * draft's date is proposed, and fast-tracked when the publisher asked for that. With no draft, or
 * a draft with no date yet, a live indicator shows when it was last published. A new indicator
 * with no date yet has none, which the column shows as not entered.
 */
export function publishingDate({
  draftStatus,
  draftScheduledPublishAt,
  draftFastTracked,
  publishedAt,
}: Pick<
  IndicatorAdminListItem,
  'draftStatus' | 'draftScheduledPublishAt' | 'draftFastTracked' | 'publishedAt'
>): PublishingDate | null {
  if (draftStatus !== null && draftScheduledPublishAt !== null) {
    if (draftStatus === 'scheduled') return { date: draftScheduledPublishAt, note: 'scheduled' };
    return {
      date: draftScheduledPublishAt,
      note: draftFastTracked ? 'proposed, fast-tracked' : 'proposed',
    };
  }
  return publishedAt === null ? null : { date: publishedAt, note: null };
}
