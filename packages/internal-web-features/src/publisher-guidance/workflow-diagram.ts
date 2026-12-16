import {
  type WorkflowGraph,
  type WorkflowNode,
  workflowGraph,
} from '@fphd/internal-workflow/diagram';
import type { IndicatorStatus } from '@fphd/utils/indicator-status';
import type { IndicatorStep } from '@fphd/utils/indicator-step';
import {
  REVIEW_RESPONSE_KINDS,
  REVIEW_RESPONSE_STEPS,
  type ReviewResponseKind,
} from '@fphd/utils/review-response-kind';

import { publishingStatus } from '../status-tag/publishing-status.ts';

/** The committed Markdown file that holds the workflow diagrams. */
export const DIAGRAM_FILE = new URL('../../indicator-workflow.md', import.meta.url);

type WorkflowContext = WorkflowNode['context'];

/** A box in the diagram: the publishing status the service shows, and what else it means. */
interface DiagramState {
  id: string;
  lines: readonly string[];
}

/**
 * An arrow in the diagram: who takes the step, what they do, and when it applies. Its label is
 * drawn on the lines given, which are broken by hand. The renderer draws each line as written, and
 * long lines overlap the labels of the arrows beside them, so each line is kept short.
 */
interface DiagramArrow {
  from: string;
  to: string;
  step: IndicatorStep | 'start_update' | 'discard';
  lines: readonly string[];
}

export interface Diagram {
  states: readonly DiagramState[];
  arrows: readonly DiagramArrow[];
  start: string;
}

/** Who takes a step, as the guidance names them. */
type Actor = 'Publisher' | 'Core team' | 'IMRG manager' | 'Reviewer' | 'Automatic';

interface ActionInput {
  indicatorStatus: IndicatorStatus;
  from: WorkflowContext;
}

/**
 * Each step as the person who takes it meets it: their role, and the button or answer that takes
 * the step, as the lines the arrow's label is drawn on. The role starts the first line. The roles
 * follow `STEP_PERMISSIONS` in `@fphd/internal-api-features`, and the words follow the indicator
 * overview's Actions tab and the review response pages, except where the guidance words a step
 * differently for publishers, such as assigning a reviewer to an update.
 */
const ACTIONS: Readonly<
  Record<IndicatorStep, (input: ActionInput) => { actor: Actor; action: readonly string[] }>
> = {
  submit: ({ indicatorStatus }) => ({
    actor: 'Publisher',
    action: indicatorStatus === 'live' ? ['Submit for review'] : ['Submit for', 'approval'],
  }),
  withdraw: () => ({ actor: 'Publisher', action: ['Withdraw', 'submission'] }),
  send_update_to_imrg: () => ({
    actor: 'Core team',
    action: ['Confirm update', 'decision (IMRG review)'],
  }),
  request_update_revisions: () => ({
    actor: 'Core team',
    action: ['Confirm update', 'decision (Request revisions)'],
  }),
  approve_update: () => ({
    actor: 'Core team',
    action: ['Confirm update', 'decision (Publish)'],
  }),
  assign_reviewers: ({ indicatorStatus, from }) => {
    const first = from.latestSubmissionStatus === 'submitted';
    const live = indicatorStatus === 'live';
    if (first) {
      return {
        actor: 'IMRG manager',
        action: live ? ['Assign', 'reviewer to indicator'] : ['Assign', 'reviewers to indicator'],
      };
    }
    return {
      actor: 'IMRG manager',
      action: live
        ? ['Change', 'reviewer for this update']
        : ['Change', 'reviewers for this indicator'],
    };
  },
  give_feedback: ({ indicatorStatus }) => ({
    actor: 'Reviewer',
    action:
      indicatorStatus === 'live'
        ? ['Review response', '(Update cannot be published', 'yet)']
        : ['Review response', '(Pre-IMRG meeting feedback)'],
  }),
  request_changes: () => ({
    actor: 'Reviewer',
    action: ['Review response', '(IMRG decision: Minor or', 'major revisions needed)'],
  }),
  approve: ({ indicatorStatus }) => ({
    actor: 'Reviewer',
    action:
      indicatorStatus === 'live'
        ? ['Review response', '(Update can be published)']
        : ['Review response', '(IMRG decision: Approved)'],
  }),
  resubmit: ({ indicatorStatus }) => ({
    actor: 'Publisher',
    action:
      indicatorStatus === 'live'
        ? ['Respond to', 'requested revisions, then', 'resubmit']
        : ['Respond to', 'revisions, then resubmit'],
  }),
  schedule: () => ({ actor: 'Core team', action: ['Confirm', 'publication date'] }),
  change_publication_date: () => ({ actor: 'Core team', action: ['Change', 'publication date'] }),
  publish: () => ({ actor: 'Automatic', action: ['Publish on the', 'confirmed date'] }),
};

/** The responses a reviewer's step records, or none for any other step. */
function responseKindsRecordedBy(step: IndicatorStep): readonly (ReviewResponseKind | null)[] {
  const kinds = REVIEW_RESPONSE_KINDS.filter((kind) => REVIEW_RESPONSE_STEPS[kind] === step);
  return kinds.length > 0 ? kinds : [null];
}

/** What the box adds to the status: whether the publisher can edit, or where review stands. */
function qualifier(context: WorkflowContext): string[] {
  const { indicatorStatus, versionStatus, isLocked, latestSubmissionStatus } = context;
  if (versionStatus !== 'draft') return [];
  if (!isLocked) return ['Publisher can edit'];
  if (latestSubmissionStatus === 'in_review') return ['Reviewers assigned'];
  const awaitingDecision = indicatorStatus === 'live' && context.latestUpdateDecision === null;
  return latestSubmissionStatus === 'submitted' && !awaitingDecision
    ? ['Waiting for reviewers']
    : [];
}

/**
 * The publishing status tag the service shows for a context. A published version belongs to a
 * live indicator. A draft sent back for changes is named by the response that sent it back.
 */
function statusLabel(context: WorkflowContext, responseKind: ReviewResponseKind | null): string {
  const { versionStatus } = context;
  const published = versionStatus === 'published';
  const face = publishingStatus({
    indicatorStatus: published ? 'live' : context.indicatorStatus,
    draftStatus: versionStatus === 'published' ? null : versionStatus,
    draftSubmissionStatus: context.latestSubmissionStatus,
    draftResponseKind: responseKind,
    draftUpdateDecision: context.latestUpdateDecision,
  });
  if (face === undefined) throw new Error(`no publishing status for ${JSON.stringify(context)}`);
  return face.label;
}

/**
 * A box's lines: every status the service shows for the workflow state, one for each response
 * that can reach it, then what else the state means. The first status line starts "Status:", and
 * each status is in bold, which the renderer draws as a bold attribute rather than a style.
 */
function stateLines(
  context: WorkflowContext,
  responseKinds: readonly (ReviewResponseKind | null)[],
): string[] {
  const labels = [...new Set(responseKinds.map((kind) => statusLabel(context, kind)))];
  return [
    ...labels.map((label, index) => `${index === 0 ? 'Status:' : 'or'} <b>${label}</b>`),
    ...qualifier(context),
  ];
}

/**
 * Throws if two workflow states drawn as one box lead to different places, so a change to the step
 * table that makes alike-named states behave differently fails rather than being drawn as one box.
 * Each state's ways out are compared by the step, its variant and the box it leads to.
 */
export function checkMergedStatesBehaveAlike(
  { nodes, arrows }: WorkflowGraph,
  boxOf: (nodeId: string) => string,
): void {
  const waysOut = (nodeId: string) =>
    arrows
      .filter(({ from }) => from === nodeId)
      .map(({ label, to }) => `${label} to ${boxOf(to)}`)
      .sort()
      .join(', ');

  const firstInBox = new Map<string, string>();
  for (const { id } of nodes) {
    const box = boxOf(id);
    const first = firstInBox.get(box);
    if (first === undefined) {
      firstInBox.set(box, id);
    } else if (waysOut(first) !== waysOut(id)) {
      throw new Error(
        `${first} and ${id} are drawn as one box, but ${first} leads ` +
          `${waysOut(first) || 'nowhere'} and ${id} leads ${waysOut(id) || 'nowhere'}`,
      );
    }
  }
}

/**
 * The diagram of every state a draft version can reach, as the service names them, and who moves
 * it between them. Workflow states the service names alike, such as a withdrawn draft and one never
 * submitted, are drawn as one box. An update starts and ends at the published indicator, which the
 * publisher updates from its overview. Starting an update and discarding a draft are outside the step
 * table, so they are drawn here: a discarded new indicator is deleted, and a discarded update leaves
 * the published indicator as it was. A resubmission that no earlier reviewer may review is left out.
 */
export function workflowDiagram(indicatorStatus: IndicatorStatus): Diagram {
  const graph = workflowGraph(indicatorStatus);
  const [first] = graph.nodes;
  if (first === undefined) throw new Error('the workflow graph has no states');

  // The responses each workflow state is reached with, which name a draft sent back for changes.
  const responseKinds = new Map<string, (ReviewResponseKind | null)[]>([[first.id, [null]]]);
  for (const { to, step } of graph.arrows) {
    const reached = responseKinds.get(to) ?? [];
    const kinds = responseKindsRecordedBy(step).filter((kind) => !reached.includes(kind));
    responseKinds.set(to, [...reached, ...kinds]);
  }

  const states = new Map<string, DiagramState>();
  const stateIds = new Map<string, string>();
  for (const { id, context } of graph.nodes) {
    const lines = stateLines(context, responseKinds.get(id) ?? [null]);
    const key = lines.join(' ');
    const drawn = states.get(key) ?? { id, lines };
    states.set(key, drawn);
    stateIds.set(id, drawn.id);
  }
  const stateOf = (nodeId: string): string => {
    const id = stateIds.get(nodeId);
    if (id === undefined) throw new Error(`no state ${nodeId}`);
    return id;
  };
  checkMergedStatesBehaveAlike(graph, stateOf);

  const arrows = new Map<string, DiagramArrow>();
  const draw = (arrow: DiagramArrow) => {
    arrows.set(`${arrow.from} ${arrow.to} ${arrow.lines.join(' ')}`, arrow);
  };

  const published = graph.nodes.find(({ context }) => context.versionStatus === 'published');
  if (published === undefined) throw new Error('the workflow graph never publishes');
  const start = stateOf(indicatorStatus === 'live' ? published.id : first.id);
  if (indicatorStatus === 'live') {
    draw({
      from: start,
      to: stateOf(first.id),
      step: 'start_update',
      lines: ['Publisher: Update indicator'],
    });
  }

  // `isDraftDiscardable` in `@fphd/internal-api-features` allows a discard only while every
  // submission of the draft was withdrawn, so a draft sent back or approved can never be discarded.
  // A draft withdrawn after it was sent back is drawn in the same box, so the label names the rule.
  // The discard is outside the step table, so the merged-state check cannot see it.
  const discardedTo = indicatorStatus === 'live' ? start : 'deleted';
  if (indicatorStatus !== 'live') states.set('Deleted', { id: discardedTo, lines: ['Deleted'] });
  draw({
    from: stateOf(first.id),
    to: discardedTo,
    step: 'discard',
    lines: ['Publisher: Discard draft', 'If it was never submitted,', 'or was withdrawn each time'],
  });

  const contexts = new Map(graph.nodes.map(({ id, context }) => [id, context]));
  // A resubmission that carries none of its reviewers, because none of them may review it again,
  // waits for the IMRG manager to assign reviewers. It is rare, and the box it reaches already says
  // so, so the diagram leaves the arrow out and shows only the usual way back to review.
  for (const arrow of graph.arrows.filter(({ reviewersCarried }) => reviewersCarried !== false)) {
    const from = contexts.get(arrow.from);
    if (from === undefined) throw new Error(`no state ${arrow.from}`);

    const { actor, action } = ACTIONS[arrow.step]({ indicatorStatus, from });
    const [firstLine, ...otherLines] = action;
    const lines = [`${actor}: ${firstLine}`, ...otherLines];
    if (arrow.reviewersCarried === true) lines.push('Goes back to the same', 'reviewers');
    draw({ from: stateOf(arrow.from), to: stateOf(arrow.to), step: arrow.step, lines });
  }

  return { states: [...states.values()], arrows: [...arrows.values()], start };
}

/** A non-breaking space, which Mermaid never breaks a line at. */
const NON_BREAKING_SPACE = '\u00a0';

/**
 * A Mermaid state diagram. A box with no arrows out of it ends the diagram. With `keepLinesWhole`,
 * each line's spaces are non-breaking. Mermaid wraps a label at 200 pixels, and GitHub ignores the
 * setting that widens it, so this keeps each line as the generator wrote it. The SVG renderer never
 * wraps, so the SVGs keep ordinary spaces.
 */
function mermaidDiagram(
  { states, arrows, start }: Diagram,
  { keepLinesWhole }: { keepLinesWhole: boolean },
): string {
  const ends = states.filter(({ id }) => !arrows.some(({ from }) => from === id));
  const label = (lines: readonly string[]) =>
    lines
      .map((line) => (keepLinesWhole ? line.replaceAll(' ', NON_BREAKING_SPACE) : line))
      .join('<br/>');

  return [
    'stateDiagram-v2',
    ...states.map(({ id, lines }) => `  state "${label(lines)}" as ${id}`),
    `  [*] --> ${start}`,
    ...arrows.map(({ from, to, lines }) => `  ${from} --> ${to} : ${label(lines)}`),
    ...ends.map(({ id }) => `  ${id} --> [*]`),
  ].join('\n');
}

/**
 * The Mermaid source of the workflow diagram for a new indicator or an update. The Markdown file
 * keeps each line of a label whole, and the SVG renderer is given ordinary spaces.
 */
export function workflowMermaid(
  indicatorStatus: IndicatorStatus,
  options: { keepLinesWhole: boolean } = { keepLinesWhole: false },
): string {
  return mermaidDiagram(workflowDiagram(indicatorStatus), options);
}

/**
 * The Markdown file of the workflow diagrams, one for a new indicator and one for an update. Its
 * prose is wrapped as Biome wraps Markdown at 100 columns. Otherwise Biome rewraps the committed
 * file and the drift test then fails against this template.
 */
export function workflowDiagramMarkdown(): string {
  return `# Indicator workflow

How an indicator moves from a draft to publication, and who moves it. Each box is named by the
publishing status the service shows for it. Each arrow names who takes the step and what they do in
the service.

The states and steps come from the step table in \`@fphd/internal-workflow\`. Run
\`pnpm --filter @fphd/internal-web-features workflow-diagram\` to write this file. A unit test fails
when the file differs from what the command would write. The same command writes each diagram as an
SVG image beside this file, which the publisher guidance shows. The spaces in the diagrams' labels
are non-breaking, so GitHub draws each line of a label as the generator wrote it.

## New indicator

\`\`\`mermaid
${workflowMermaid('new', { keepLinesWhole: true })}
\`\`\`

## Update to a live indicator

\`\`\`mermaid
${workflowMermaid('live', { keepLinesWhole: true })}
\`\`\`
`;
}
