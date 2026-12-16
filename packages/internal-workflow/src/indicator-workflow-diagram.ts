import type { IndicatorStatus } from '@fphd/utils/indicator-status';
import type { IndicatorStep } from '@fphd/utils/indicator-step';
import { UPDATE_DECISIONS } from '@fphd/utils/update-decision';

import {
  allowedSteps,
  carriesReviewers,
  type IndicatorWorkflowContext,
  nextState,
  updateDecisionsAfter,
} from './indicator-workflow.ts';

/**
 * A state in the diagram. It stands for every reachable context with the same version status,
 * lock and latest submission status. The update decision is part of the state only where the
 * workflow reads it, so contexts that differ only in a decision no step checks are drawn as one.
 * `context` is the first context reached that the state stands for.
 */
export interface WorkflowNode {
  id: string;
  context: IndicatorWorkflowContext;
}

/**
 * A step from one state to another. `label` names the step, and any variant of it.
 * `reviewersCarried` says, for a step that carries reviewers onto its new submission, whether any
 * were carried; it is absent for every other step.
 */
export interface WorkflowArrow {
  from: string;
  to: string;
  step: IndicatorStep;
  label: string;
  reviewersCarried?: boolean;
}

export interface WorkflowGraph {
  nodes: readonly WorkflowNode[];
  arrows: readonly WorkflowArrow[];
}

const UPDATE_DECISION_VALUES = [null, ...UPDATE_DECISIONS] as const;

/** Whether some step's openness in this context depends on the latest submission's decision. */
function readsUpdateDecision(context: IndicatorWorkflowContext): boolean {
  const stepsWith = (decision: IndicatorWorkflowContext['latestUpdateDecision']) =>
    allowedSteps({ ...context, latestUpdateDecision: decision }).join(' ');
  const steps = new Set(UPDATE_DECISION_VALUES.map(stepsWith));
  return steps.size > 1;
}

function nodeOf(context: IndicatorWorkflowContext): WorkflowNode {
  const { versionStatus, isLocked, latestSubmissionStatus, latestUpdateDecision } = context;
  const parts = [versionStatus, isLocked ? 'locked' : 'unlocked', latestSubmissionStatus ?? 'none'];
  if (readsUpdateDecision(context)) parts.push(latestUpdateDecision ?? 'none');

  return { id: parts.join('_'), context };
}

function contextKey(context: IndicatorWorkflowContext): string {
  return JSON.stringify([
    context.indicatorStatus,
    context.versionStatus,
    context.isLocked,
    context.latestSubmissionStatus,
    context.latestUpdateDecision,
  ]);
}

/**
 * Every context that taking `step` can lead to, with the arrow label for each. A step that carries
 * reviewers onto its new submission leads to two states, one with reviewers carried over and one
 * without. A step that records one of several decisions leads to a context for each decision.
 */
function stepOutcomes(
  context: IndicatorWorkflowContext,
  step: IndicatorStep,
): { label: string; reviewersCarried?: boolean; context: IndicatorWorkflowContext }[] {
  const carries = carriesReviewers(step, context.indicatorStatus);
  const carriedReviewerCounts = carries ? [0, 1] : [0];

  return carriedReviewerCounts.flatMap((carriedReviewerCount) => {
    const next = nextState(context, step, { carriedReviewerCount });
    if (!next.ok) throw new Error(`${step} is allowed but has no next state`);

    const label = !carries
      ? step
      : `${step} ${carriedReviewerCount > 0 ? 'with reviewers carried over' : 'with no reviewers to carry'}`;

    return updateDecisionsAfter(context, step).map((latestUpdateDecision) => ({
      label,
      ...(carries ? { reviewersCarried: carriedReviewerCount > 0 } : {}),
      context: {
        indicatorStatus: context.indicatorStatus,
        versionStatus: next.state.versionStatus,
        isLocked: next.state.isLocked,
        latestSubmissionStatus: next.state.submissionStatus,
        latestUpdateDecision,
      },
    }));
  });
}

/**
 * Every state an indicator's draft version can reach from an unlocked draft with no submission,
 * and every step between them. It throws when one step from one state could lead to two different
 * states, because that means the diagram has drawn two contexts that behave differently as one.
 */
export function workflowGraph(indicatorStatus: IndicatorStatus): WorkflowGraph {
  const start: IndicatorWorkflowContext = {
    indicatorStatus,
    versionStatus: 'draft',
    isLocked: false,
    latestSubmissionStatus: null,
    latestUpdateDecision: null,
  };
  const queue = [start];
  const seen = new Set([contextKey(start)]);
  const nodes = new Map<string, WorkflowNode>();
  const arrows = new Map<string, WorkflowArrow>();

  for (let context = queue.shift(); context !== undefined; context = queue.shift()) {
    const from = nodeOf(context);
    if (!nodes.has(from.id)) nodes.set(from.id, from);

    for (const step of allowedSteps(context)) {
      for (const outcome of stepOutcomes(context, step)) {
        const to = nodeOf(outcome.context).id;
        const key = `${from.id} ${outcome.label}`;
        const drawn = arrows.get(key);
        if (drawn !== undefined && drawn.to !== to) {
          throw new Error(
            `${outcome.label} from ${from.id} leads to both ${drawn.to} and ${to}, ` +
              'so the diagram has merged states that behave differently',
          );
        }
        const { label, reviewersCarried } = outcome;
        arrows.set(key, {
          from: from.id,
          to,
          step,
          label,
          ...(reviewersCarried === undefined ? {} : { reviewersCarried }),
        });

        const next = contextKey(outcome.context);
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(outcome.context);
        }
      }
    }
  }

  return { nodes: [...nodes.values()], arrows: [...arrows.values()] };
}
