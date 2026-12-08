import type { IndicatorStatus } from '@fphd/utils/indicator-status';
import type { IndicatorStep } from '@fphd/utils/indicator-step';
import { UPDATE_DECISIONS } from '@fphd/utils/update-decision';

import {
  allowedSteps,
  carriesReviewers,
  type IndicatorWorkflowContext,
  nextState,
  stepGuard,
  updateDecisionsAfter,
} from './indicator-workflow.ts';

/** The committed Markdown file that holds the workflow diagrams. */
export const DIAGRAM_FILE = new URL('../indicator-workflow.md', import.meta.url);

/**
 * A state in the diagram. It stands for every reachable context with the same version status,
 * lock and latest submission status. The update decision is part of the state only where the
 * workflow reads it, so contexts that differ only in a decision no step checks are drawn as one.
 */
interface WorkflowNode {
  id: string;
  lines: readonly string[];
}

/** A step from one state to another. `label` names the step, and any variant of it. */
interface WorkflowArrow {
  from: string;
  to: string;
  step: IndicatorStep;
  label: string;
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
  const lock = isLocked ? 'locked' : 'unlocked';
  const submission = latestSubmissionStatus ?? 'none';
  const parts = [versionStatus, lock, submission];
  const lines = [`${versionStatus}, ${lock}`, `submission: ${submission}`];

  if (readsUpdateDecision(context)) {
    const decision = latestUpdateDecision ?? 'none';
    parts.push(decision);
    lines.push(`decision: ${decision}`);
  }

  return { id: parts.join('_'), lines };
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
): { label: string; context: IndicatorWorkflowContext }[] {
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
    nodes.set(from.id, from);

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
        arrows.set(key, { from: from.id, to, step, label: outcome.label });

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

/** A Mermaid state diagram of the graph. A state with no steps out of it ends the diagram. */
function mermaid({ nodes, arrows }: WorkflowGraph): string {
  const [first] = nodes;
  if (first === undefined) throw new Error('the workflow graph has no states');
  const ends = nodes.filter(({ id }) => !arrows.some(({ from }) => from === id));

  return [
    '```mermaid',
    'stateDiagram-v2',
    ...nodes.map(({ id, lines }) => `  state "${lines.join('<br/>')}" as ${id}`),
    `  [*] --> ${first.id}`,
    ...arrows.map(
      ({ from, to, step, label }) => `  ${from} --> ${to} : ${label}<br/>${stepGuard(step)}`,
    ),
    ...ends.map(({ id }) => `  ${id} --> [*]`),
    '```',
  ].join('\n');
}

/**
 * The Markdown file of the workflow diagrams, one for a new indicator and one for an update. Its
 * prose is wrapped as Biome wraps Markdown at 100 columns. Otherwise Biome rewraps the committed
 * file and the drift test then fails against this template.
 */
export function indicatorWorkflowDiagram(): string {
  return `# Indicator workflow

Every state an indicator's draft version can reach, and the steps between them, as the step table in
[\`src/indicator-workflow.ts\`](src/indicator-workflow.ts) allows. Each arrow names the step and
summarises the table's rules for it. The diagrams leave out who may take a step and the
preconditions each step checks for itself, which live outside the table.

Run \`pnpm --filter @fphd/internal-workflow workflow-diagram\` to write this file from the table. A
unit test fails when the file differs from what the command would write.

## New indicator

A new indicator's draft, from its first submission to the publication of its first version.

${mermaid(workflowGraph('new'))}

## Update to a live indicator

An update to a live indicator, from its first submission to its publication. The core team's
decision on the latest submission appears in a state only where some step checks it.

${mermaid(workflowGraph('live'))}
`;
}
