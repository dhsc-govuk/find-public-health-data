import {
  type PublishingState,
  type PublishingStatusKey,
  publishingStatus as publishingStatusOf,
} from '@fphd/internal-api-features/contract';

type Colour = 'blue' | 'green' | 'grey' | 'orange' | 'red' | 'teal' | 'yellow';

export interface TagFace {
  label: string;
  /** The wording where no column header names the status, as under an indicator's heading. */
  standaloneLabel?: string;
  colour: Colour;
}

export type { PublishingState };

const COLOURS: Record<PublishingStatusKey, Colour> = {
  incomplete: 'blue',
  scheduled: 'yellow',
  pendingReview: 'yellow',
  pendingScheduling: 'yellow',
  pendingDecision: 'yellow',
  revisionsAdvised: 'orange',
  minorRevisions: 'orange',
  majorRevisions: 'red',
  updateSentBack: 'orange',
  published: 'green',
};

/**
 * The publishing status's tag: its wording, which the API shares so the dashboard can sort by it,
 * and its colour. A new indicator with no draft has no status, so it has no tag.
 */
export function publishingStatus(state: PublishingState): TagFace | undefined {
  const status = publishingStatusOf(state);
  return status === undefined ? undefined : { label: status.label, colour: COLOURS[status.key] };
}
