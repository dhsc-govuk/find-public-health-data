import type {
  DraftStatus,
  DraftSubmissionStatus,
  IndicatorStatus,
  ReviewResponseKind,
  UpdateDecision,
} from './contract.ts';

/**
 * Each publishing status a publisher can see. The web gives each its tag colour, and the
 * dashboard query sorts by the label, so both read the wording from here.
 */
export type PublishingStatusKey =
  | 'incomplete'
  | 'scheduled'
  | 'pendingReview'
  | 'pendingScheduling'
  | 'pendingDecision'
  | 'revisionsAdvised'
  | 'minorRevisions'
  | 'majorRevisions'
  | 'updateSentBack'
  | 'published';

/** Each status's wording on a new indicator. An update's label adds "Update " in front. */
export const PUBLISHING_STATUS_LABELS: Record<PublishingStatusKey, string> = {
  incomplete: 'Incomplete',
  scheduled: 'Publishing scheduled',
  pendingReview: 'Pending review',
  pendingScheduling: 'Pending scheduling',
  pendingDecision: 'Pending decision',
  revisionsAdvised: 'Revisions or clarifications advised',
  minorRevisions: 'Minor revisions needed',
  majorRevisions: 'Major revisions needed',
  // An update sent back reads the same whoever sent it and whatever they asked for, and is
  // already named as an update by its indicator status, so it takes no "Update " prefix.
  updateSentBack: 'Revisions or clarifications needed',
  published: 'Published',
};

/** The statuses whose label takes no "Update " prefix on a live indicator. */
const UNPREFIXED: readonly PublishingStatusKey[] = ['updateSentBack', 'published'];

/** The status's label, which on a live indicator names it as an update where it needs to. */
export function publishingStatusLabel(key: PublishingStatusKey, live: boolean): string {
  const label = PUBLISHING_STATUS_LABELS[key];
  return live && !UNPREFIXED.includes(key) ? `Update ${label.toLowerCase()}` : label;
}

// A withdrawn submission leaves the draft as it was before it was submitted, and one sent back for
// changes is named by what its response asked for.
const SUBMISSION_STATUS: Partial<Record<DraftSubmissionStatus, PublishingStatusKey>> = {
  submitted: 'pendingReview',
  in_review: 'pendingReview',
  approved: 'pendingScheduling',
};

const CHANGES_REQUESTED: Record<Exclude<ReviewResponseKind, 'approved'>, PublishingStatusKey> = {
  pre_imrg_feedback: 'revisionsAdvised',
  minor_revisions: 'minorRevisions',
  major_revisions: 'majorRevisions',
};

export interface PublishingState {
  indicatorStatus: IndicatorStatus;
  draftStatus: DraftStatus | null;
  draftSubmissionStatus: DraftSubmissionStatus | null;
  draftResponseKind: ReviewResponseKind | null;
  draftUpdateDecision: UpdateDecision | null;
}

export interface PublishingStatus {
  key: PublishingStatusKey;
  label: string;
}

/** Where the draft's latest submission stands, if that names the draft's status. */
function submissionStatus({
  indicatorStatus,
  draftSubmissionStatus,
  draftResponseKind,
  draftUpdateDecision,
}: PublishingState): PublishingStatusKey | undefined {
  // A submitted update waits for the core team to decide what happens to it, before any review.
  if (
    indicatorStatus === 'live' &&
    draftSubmissionStatus === 'submitted' &&
    draftUpdateDecision === null
  ) {
    return 'pendingDecision';
  }
  if (draftSubmissionStatus === 'changes_requested') {
    return draftResponseKind === null || draftResponseKind === 'approved'
      ? undefined
      : CHANGES_REQUESTED[draftResponseKind];
  }
  return draftSubmissionStatus === null ? undefined : SUBMISSION_STATUS[draftSubmissionStatus];
}

/** Which status the state is in, before any "Update " prefix. */
function publishingStatusKey(state: PublishingState): PublishingStatusKey | undefined {
  const { indicatorStatus, draftStatus, draftSubmissionStatus } = state;

  if (draftStatus === null) return indicatorStatus === 'live' ? 'published' : undefined;
  if (
    indicatorStatus === 'live' &&
    draftStatus === 'draft' &&
    draftSubmissionStatus === 'changes_requested'
  ) {
    return 'updateSentBack';
  }
  if (draftStatus === 'scheduled') return 'scheduled';
  return submissionStatus(state) ?? 'incomplete';
}

/**
 * What is in flight: the draft, or where its latest submission stands, except that a scheduled
 * version is named as scheduled whatever its submission says. A draft of a live indicator is an
 * update, so its label says so; a live indicator with no draft is published as it stands. A new
 * indicator with no draft cannot be made, so it has no status.
 */
export function publishingStatus(state: PublishingState): PublishingStatus | undefined {
  const key = publishingStatusKey(state);
  if (key === undefined) return undefined;

  return { key, label: publishingStatusLabel(key, state.indicatorStatus === 'live') };
}
