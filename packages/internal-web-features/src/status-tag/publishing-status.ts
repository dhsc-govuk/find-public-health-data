import type {
  DraftStatus,
  DraftSubmissionStatus,
  IndicatorStatus,
  ReviewResponseKind,
  UpdateDecision,
} from '@fphd/internal-api-features/contract';

type Colour = 'blue' | 'green' | 'grey' | 'orange' | 'red' | 'teal' | 'yellow';

export interface TagFace {
  label: string;
  /** The wording where no column header names the status, as under an indicator's heading. */
  standaloneLabel?: string;
  colour: Colour;
}

const DRAFT_STATUS: Record<DraftStatus, TagFace> = {
  draft: { label: 'Incomplete', colour: 'blue' },
  scheduled: { label: 'Publishing scheduled', colour: 'yellow' },
};

// A withdrawn submission leaves the draft as it was before it was submitted, and one sent back for
// changes is named by what its response asked for.
const SUBMISSION_STATUS: Partial<Record<DraftSubmissionStatus, TagFace>> = {
  submitted: { label: 'Pending review', colour: 'yellow' },
  in_review: { label: 'Pending review', colour: 'yellow' },
  approved: { label: 'Pending scheduling', colour: 'yellow' },
};

// A submitted update waits for the core team to decide what happens to it, before any review.
const PENDING_DECISION: TagFace = { label: 'Pending decision', colour: 'yellow' };

const CHANGES_REQUESTED: Record<Exclude<ReviewResponseKind, 'approved'>, TagFace> = {
  pre_imrg_feedback: { label: 'Revisions or clarifications advised', colour: 'orange' },
  minor_revisions: { label: 'Minor revisions needed', colour: 'orange' },
  major_revisions: { label: 'Major revisions needed', colour: 'red' },
};

// An update sent back reads the same whoever sent it and whatever they asked for, and is already
// named as an update by its indicator status, so it takes no "Update " prefix.
const UPDATE_SENT_BACK: TagFace = { label: 'Revisions or clarifications needed', colour: 'orange' };

const PUBLISHED: TagFace = { label: 'Published', colour: 'green' };

export interface PublishingState {
  indicatorStatus: IndicatorStatus;
  draftStatus: DraftStatus | null;
  draftSubmissionStatus: DraftSubmissionStatus | null;
  draftResponseKind: ReviewResponseKind | null;
  draftUpdateDecision: UpdateDecision | null;
}

/** Where the draft's latest submission stands, if that names the draft's label. */
function submissionFace({
  indicatorStatus,
  draftSubmissionStatus,
  draftResponseKind,
  draftUpdateDecision,
}: PublishingState): TagFace | undefined {
  if (
    indicatorStatus === 'live' &&
    draftSubmissionStatus === 'submitted' &&
    draftUpdateDecision === null
  ) {
    return PENDING_DECISION;
  }
  if (draftSubmissionStatus === 'changes_requested') {
    return draftResponseKind === null || draftResponseKind === 'approved'
      ? undefined
      : CHANGES_REQUESTED[draftResponseKind];
  }
  return draftSubmissionStatus === null ? undefined : SUBMISSION_STATUS[draftSubmissionStatus];
}

/**
 * What is in flight: the draft, or where its latest submission stands, except that a scheduled
 * version is named as scheduled whatever its submission says. A draft of a live indicator is an
 * update, so its label says so; a live indicator with no draft is published as it stands. A new
 * indicator with no draft cannot be made, so it has no label.
 */
export function publishingStatus(state: PublishingState): TagFace | undefined {
  const { indicatorStatus, draftStatus } = state;

  if (draftStatus === null) return indicatorStatus === 'live' ? PUBLISHED : undefined;
  if (
    indicatorStatus === 'live' &&
    draftStatus === 'draft' &&
    state.draftSubmissionStatus === 'changes_requested'
  ) {
    return UPDATE_SENT_BACK;
  }

  const { colour, label } =
    draftStatus === 'scheduled'
      ? DRAFT_STATUS.scheduled
      : (submissionFace(state) ?? DRAFT_STATUS[draftStatus]);

  return indicatorStatus === 'live'
    ? { colour, label: `Update ${label.toLowerCase()}` }
    : { colour, label };
}
