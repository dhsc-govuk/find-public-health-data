import { readFile } from 'node:fs/promises';

import { INDICATOR_STEPS } from '@fphd/utils/indicator-step';
import { describe, expect, it } from 'vitest';

import {
  DIAGRAM_FILE,
  indicatorWorkflowDiagram,
  type WorkflowGraph,
  workflowGraph,
} from './indicator-workflow-diagram.ts';

const newIndicator = workflowGraph('new');
const update = workflowGraph('live');

function stepsOf({ arrows }: WorkflowGraph): string[] {
  return arrows.map(({ step }) => step);
}

function endsOf({ nodes, arrows }: WorkflowGraph): string[] {
  return nodes.filter(({ id }) => !arrows.some(({ from }) => from === id)).map(({ id }) => id);
}

it('matches the committed diagram file', async () => {
  expect(
    await readFile(DIAGRAM_FILE, 'utf8'),
    'Run `pnpm --filter @fphd/internal-workflow workflow-diagram` and commit the result',
  ).toBe(indicatorWorkflowDiagram());
});

it.each(INDICATOR_STEPS)('draws %s on at least one diagram', (step) => {
  expect([...stepsOf(newIndicator), ...stepsOf(update)]).toContain(step);
});

it.each([
  ['a new indicator', newIndicator],
  ['an update', update],
])(
  'starts %s from an unlocked draft with no submission and ends only at publication',
  (_, graph) => {
    expect(graph.nodes[0]?.id).toBe('draft_unlocked_none');
    expect(endsOf(graph)).toEqual(['published_locked_approved']);
  },
);

describe('a new indicator', () => {
  it('never draws the core team decision steps', () => {
    expect(stepsOf(newIndicator)).not.toContain('send_update_to_imrg');
    expect(newIndicator.nodes.flatMap(({ lines }) => lines)).not.toContainEqual(
      expect.stringMatching(/^triage:/),
    );
  });

  it('resubmits to its reviewers when they are carried over, or for new reviewers otherwise', () => {
    const resubmits = newIndicator.arrows.filter(({ step }) => step === 'resubmit');

    expect(resubmits.map(({ to, label }) => [label, to])).toEqual([
      ['resubmit with no reviewers to carry', 'draft_locked_submitted'],
      ['resubmit with reviewers carried over', 'draft_locked_in_review'],
    ]);
  });
});

describe('an update', () => {
  it('splits a submitted update by whether the core team has decided on it', () => {
    const submitted = update.nodes.filter(({ id }) => id.startsWith('draft_locked_submitted'));

    expect(submitted.map(({ id }) => id)).toEqual([
      'draft_locked_submitted_none',
      'draft_locked_submitted_imrg_review',
    ]);
  });

  it('draws one approved state for both publish decisions, which no later step reads', () => {
    const approvals = update.arrows.filter(({ step }) => step === 'approve_update');

    expect(approvals).toEqual([
      {
        from: 'draft_locked_submitted_none',
        to: 'draft_locked_approved',
        step: 'approve_update',
        label: 'approve_update',
      },
    ]);
  });

  it('resubmits with no reviewers carried, for the core team to decide on again', () => {
    const resubmits = update.arrows.filter(({ step }) => step === 'resubmit');

    expect(resubmits.map(({ to }) => to)).toEqual(['draft_locked_submitted_none']);
  });
});
