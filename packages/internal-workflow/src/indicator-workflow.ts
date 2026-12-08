import type { schema } from '@fphd/db';
import type { IndicatorStatus } from '@fphd/utils/indicator-status';
import { INDICATOR_STEPS, type IndicatorStep } from '@fphd/utils/indicator-step';
import type { IndicatorSubmissionStatus } from '@fphd/utils/indicator-submission-status';
import type { UpdateDecision } from '@fphd/utils/update-decision';

type VersionStatus = schema.IndicatorVersionStatus;

/**
 * What the workflow reads to decide which steps are open: whether the indicator has been
 * published, and the state of its draft version and of that version's latest submission.
 */
export interface IndicatorWorkflowContext {
  indicatorStatus: IndicatorStatus;
  versionStatus: VersionStatus;
  isLocked: boolean;
  /** Null until the version is submitted for the first time. */
  latestSubmissionStatus: IndicatorSubmissionStatus | null;
  /** The core team's decision on the latest submission of an update; null until it is made. */
  latestUpdateDecision: UpdateDecision | null;
}

/** The version's status and lock, and the status of its submission, after a step is taken. */
interface IndicatorWorkflowState {
  versionStatus: VersionStatus;
  submissionStatus: IndicatorSubmissionStatus;
  isLocked: boolean;
}

interface StepEntry {
  from: {
    indicatorStatuses: readonly IndicatorStatus[];
    versionStatuses: readonly VersionStatus[];
    isLocked: boolean;
    submissionStatuses: readonly (IndicatorSubmissionStatus | null)[];
    /**
     * The core team's decisions on an update that the step is open from, or any decision when
     * absent. A new indicator's submission never has a decision, so this applies to an update only.
     */
    updateDecisions?: readonly (UpdateDecision | null)[];
  };
  leadsTo: IndicatorWorkflowState;
  /**
   * A short plain-English summary of the rules in `from`. The workflow diagram shows it on the
   * step's arrows, so it must read true for both a new indicator and an update.
   */
  guard: string;
  /** Whether the step starts a new submission, which has no update decision yet. */
  startsSubmission?: true;
  /** The core team's decisions on an update, one of which the step records on its submission. */
  recordsUpdateDecisions?: readonly UpdateDecision[];
  /**
   * The indicator statuses for which the step's new submission takes over the latest submission's
   * reviewers. If any are carried onto it, the new submission goes straight to 'in_review' instead
   * of 'submitted'.
   */
  carriesReviewersFor?: readonly IndicatorStatus[];
}

// A reviewer responds to a new indicator in review, or to an update the core team sent to IMRG.
const RESPONSE_FROM: StepEntry['from'] = {
  indicatorStatuses: ['new', 'live'],
  versionStatuses: ['draft'],
  isLocked: true,
  submissionStatuses: ['in_review'],
  updateDecisions: ['imrg_review'],
};

// The core team decides once what happens to a submitted update, before any reviewers are
// assigned to it. Each of its three steps records the decision on the submission.
const UPDATE_DECISION_FROM: StepEntry['from'] = {
  indicatorStatuses: ['live'],
  versionStatuses: ['draft'],
  isLocked: true,
  submissionStatuses: ['submitted'],
  updateDecisions: [null],
};

const STEPS: Readonly<Record<IndicatorStep, StepEntry>> = {
  // Submits a new indicator's draft, or an update to a live indicator. A submitted update waits
  // for the core team's decision on it before any reviewers are assigned.
  submit: {
    from: {
      indicatorStatuses: ['new', 'live'],
      versionStatuses: ['draft'],
      isLocked: false,
      submissionStatuses: [null, 'withdrawn'],
    },
    leadsTo: { versionStatus: 'draft', submissionStatus: 'submitted', isLocked: true },
    guard: 'Unlocked draft with no submission, or a withdrawn one',
    startsSubmission: true,
  },
  // The publisher can withdraw a submission until reviewers are assigned to it. A resubmission that
  // carries its reviewers over starts in 'in_review', so it cannot be withdrawn.
  withdraw: {
    from: {
      indicatorStatuses: ['new', 'live'],
      versionStatuses: ['draft'],
      isLocked: true,
      submissionStatuses: ['submitted'],
    },
    leadsTo: { versionStatus: 'draft', submissionStatus: 'withdrawn', isLocked: false },
    guard: 'Submitted, before reviewers are assigned',
  },
  // Sending an update to IMRG leaves its submission waiting for reviewers, as a new indicator's
  // submission waits.
  send_update_to_imrg: {
    from: UPDATE_DECISION_FROM,
    leadsTo: { versionStatus: 'draft', submissionStatus: 'submitted', isLocked: true },
    guard: 'Update submitted, not yet decided',
    recordsUpdateDecisions: ['imrg_review'],
  },
  // Asking for revisions ends the submission and unlocks the draft, as a reviewer's feedback does.
  request_update_revisions: {
    from: UPDATE_DECISION_FROM,
    leadsTo: { versionStatus: 'draft', submissionStatus: 'changes_requested', isLocked: false },
    guard: 'Update submitted, not yet decided',
    recordsUpdateDecisions: ['request_revisions'],
  },
  // Approving an update for publishing without IMRG review ends the submission as approved, and
  // keeps the draft locked, ready to schedule.
  approve_update: {
    from: UPDATE_DECISION_FROM,
    leadsTo: { versionStatus: 'draft', submissionStatus: 'approved', isLocked: true },
    guard: 'Update submitted, not yet decided',
    recordsUpdateDecisions: ['publish_with_history', 'publish_without_history'],
  },
  // Assigns the first reviewers to a submission, or changes them: a new indicator's, or an
  // update's once the core team has sent it to IMRG.
  assign_reviewers: {
    from: {
      indicatorStatuses: ['new', 'live'],
      versionStatuses: ['draft'],
      isLocked: true,
      submissionStatuses: ['submitted', 'in_review'],
      updateDecisions: ['imrg_review'],
    },
    leadsTo: { versionStatus: 'draft', submissionStatus: 'in_review', isLocked: true },
    guard: 'Submitted or in review (an update once sent to IMRG)',
  },
  // A reviewer's response ends the review round. Giving feedback and requesting changes both
  // unlock the draft so the publisher can edit it. Approving keeps it locked, ready to schedule.
  // An update's reviewer approves it or sends it back with feedback. Only a new indicator gets
  // the IMRG meeting's minor or major revisions.
  give_feedback: {
    from: RESPONSE_FROM,
    leadsTo: { versionStatus: 'draft', submissionStatus: 'changes_requested', isLocked: false },
    guard: 'In review (an update once sent to IMRG)',
  },
  request_changes: {
    from: { ...RESPONSE_FROM, indicatorStatuses: ['new'] },
    leadsTo: { versionStatus: 'draft', submissionStatus: 'changes_requested', isLocked: false },
    guard: 'New indicator in review only',
  },
  approve: {
    from: RESPONSE_FROM,
    leadsTo: { versionStatus: 'draft', submissionStatus: 'approved', isLocked: true },
    guard: 'In review (an update once sent to IMRG)',
  },
  // A new indicator's resubmission goes back to its reviewers. An update's starts a submission
  // with no reviewers and no decision, which waits for the core team to decide on it again.
  resubmit: {
    from: {
      indicatorStatuses: ['new', 'live'],
      versionStatuses: ['draft'],
      isLocked: false,
      submissionStatuses: ['changes_requested'],
    },
    leadsTo: { versionStatus: 'draft', submissionStatus: 'submitted', isLocked: true },
    carriesReviewersFor: ['new'],
    guard: 'Unlocked draft with changes requested',
    startsSubmission: true,
  },
  // An admin confirms the publication date of an approved new indicator or update, and the
  // version becomes scheduled.
  schedule: {
    from: {
      indicatorStatuses: ['new', 'live'],
      versionStatuses: ['draft'],
      isLocked: true,
      submissionStatuses: ['approved'],
    },
    leadsTo: { versionStatus: 'scheduled', submissionStatus: 'approved', isLocked: true },
    guard: 'Approved and locked draft',
  },
  // Changes the publication date of a scheduled version, which stays scheduled with the new date.
  // The step stays open until the version is published.
  change_publication_date: {
    from: {
      indicatorStatuses: ['new', 'live'],
      versionStatuses: ['scheduled'],
      isLocked: true,
      submissionStatuses: ['approved'],
    },
    leadsTo: { versionStatus: 'scheduled', submissionStatus: 'approved', isLocked: true },
    guard: 'Scheduled, until published',
  },
  // Publishes a scheduled version at its publication time: a new indicator's first version, or an
  // update to a live indicator, which replaces the version published before it. The version stays
  // locked once it is published.
  publish: {
    from: {
      indicatorStatuses: ['new', 'live'],
      versionStatuses: ['scheduled'],
      isLocked: true,
      submissionStatuses: ['approved'],
    },
    leadsTo: { versionStatus: 'published', submissionStatus: 'approved', isLocked: true },
    guard: 'Scheduled, at its publication time',
  },
};

/** What a step carries over from the latest submission onto the new one it starts. */
export interface IndicatorStepCarry {
  /** How many of the latest submission's reviewers move onto the new submission. */
  carriedReviewerCount: number;
}

export type IndicatorNextState =
  | { ok: true; state: IndicatorWorkflowState }
  | { ok: false; reason: 'not_allowed' };

function isOpen({ from }: StepEntry, context: IndicatorWorkflowContext): boolean {
  return (
    from.indicatorStatuses.includes(context.indicatorStatus) &&
    from.versionStatuses.includes(context.versionStatus) &&
    from.isLocked === context.isLocked &&
    from.submissionStatuses.includes(context.latestSubmissionStatus) &&
    (context.indicatorStatus === 'new' ||
      (from.updateDecisions?.includes(context.latestUpdateDecision) ?? true))
  );
}

/**
 * The state that taking `step` now would lead to, or 'not_allowed' if the step is not open.
 * A new submission that carries reviewers over starts in 'in_review' rather than 'submitted'.
 * The carried reviewers change only where the step leads, never whether it is open.
 */
export function nextState(
  context: IndicatorWorkflowContext,
  step: IndicatorStep,
  { carriedReviewerCount }: IndicatorStepCarry = { carriedReviewerCount: 0 },
): IndicatorNextState {
  const entry = STEPS[step];

  if (!isOpen(entry, context)) return { ok: false, reason: 'not_allowed' };

  return carriesReviewers(step, context.indicatorStatus) && carriedReviewerCount > 0
    ? { ok: true, state: { ...entry.leadsTo, submissionStatus: 'in_review' } }
    : { ok: true, state: entry.leadsTo };
}

/**
 * Whether `step` starts a new submission that takes over the latest submission's reviewers who may
 * still review the indicator, as it does for a new indicator's resubmission.
 */
export function carriesReviewers(step: IndicatorStep, indicatorStatus: IndicatorStatus): boolean {
  return STEPS[step].carriesReviewersFor?.includes(indicatorStatus) ?? false;
}

/** The steps open in this context, without checking which user may take them. */
export function allowedSteps(context: IndicatorWorkflowContext): IndicatorStep[] {
  return INDICATOR_STEPS.filter((step) => isOpen(STEPS[step], context));
}

/** The plain-English summary of the rules that open `step`, as the workflow diagram shows it. */
export function stepGuard(step: IndicatorStep): string {
  return STEPS[step].guard;
}

/**
 * The core team's decisions on a submitted update that taking `step` records, according to the
 * step table. Empty for a step that records none.
 */
export function recordedUpdateDecisions(step: IndicatorStep): readonly UpdateDecision[] {
  return STEPS[step].recordsUpdateDecisions ?? [];
}

/**
 * The core team's decisions that the latest submission may have once `step` is taken. A step that
 * starts a new submission leaves no decision. A step that records a decision leaves one of those it
 * records. Every other step leaves the decision as it was.
 */
export function updateDecisionsAfter(
  context: IndicatorWorkflowContext,
  step: IndicatorStep,
): readonly (UpdateDecision | null)[] {
  if (STEPS[step].startsSubmission) return [null];
  const recorded = recordedUpdateDecisions(step);
  return recorded.length > 0 ? recorded : [context.latestUpdateDecision];
}
