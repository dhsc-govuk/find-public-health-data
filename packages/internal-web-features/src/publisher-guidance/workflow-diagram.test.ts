import { readFile } from 'node:fs/promises';

import { INDICATOR_STEPS } from '@fphd/utils/indicator-step';
import { describe, expect, it } from 'vitest';

import {
  checkMergedStatesBehaveAlike,
  DIAGRAM_FILE,
  type Diagram,
  workflowDiagram,
  workflowDiagramMarkdown,
} from './workflow-diagram.ts';

const newIndicator = workflowDiagram('new');
const update = workflowDiagram('live');

function linesOf({ states }: Diagram, id: string): readonly string[] | undefined {
  return states.find((state) => state.id === id)?.lines;
}

function arrowsOf({ arrows }: Diagram, step: string) {
  return arrows.filter((arrow) => arrow.step === step);
}

/** An arrow's label as one line, whatever lines it is broken into. */
function labelOf({ lines }: { lines: readonly string[] }): string {
  return lines.join(' ');
}

it('matches the committed diagram file', async () => {
  expect(
    await readFile(DIAGRAM_FILE, 'utf8'),
    'Run `pnpm --filter @fphd/internal-web-features workflow-diagram` and commit the result',
  ).toBe(workflowDiagramMarkdown());
});

it.each(INDICATOR_STEPS)('draws %s on at least one diagram', (step) => {
  expect([...arrowsOf(newIndicator, step), ...arrowsOf(update, step)]).not.toEqual([]);
});

it.each([
  ['a new indicator', newIndicator],
  ['an update', update],
])('names who takes every step on %s', (_, diagram) => {
  for (const { lines } of diagram.arrows) {
    expect(lines[0]).toMatch(/^(Publisher|Core team|IMRG manager|Reviewer|Automatic): /);
  }
});

describe('a new indicator', () => {
  it('starts at an incomplete draft and ends at publication or deletion', () => {
    expect(linesOf(newIndicator, newIndicator.start)).toEqual([
      'Status: <b>Incomplete</b>',
      'Publisher can edit',
    ]);
    const ends = newIndicator.states.filter(
      ({ id }) => !newIndicator.arrows.some(({ from }) => from === id),
    );
    expect(ends.map(({ lines }) => lines)).toEqual([['Status: <b>Published</b>'], ['Deleted']]);
  });

  it('deletes the indicator when its draft is discarded', () => {
    expect(arrowsOf(newIndicator, 'discard')).toEqual([
      {
        from: newIndicator.start,
        to: 'deleted',
        step: 'discard',
        lines: [
          'Publisher: Discard draft',
          'If it was never submitted,',
          'or was withdrawn each time',
        ],
      },
    ]);
  });

  it('returns a withdrawn submission to the incomplete draft it was', () => {
    expect(arrowsOf(newIndicator, 'withdraw').map(({ to }) => to)).toEqual([newIndicator.start]);
  });

  it('names a draft sent back for changes by each response that can send it back', () => {
    const [sentBack] = arrowsOf(newIndicator, 'give_feedback');

    expect(linesOf(newIndicator, sentBack?.to ?? '')).toEqual([
      'Status: <b>Revisions or clarifications advised</b>',
      'or <b>Minor revisions needed</b>',
      'or <b>Major revisions needed</b>',
      'Publisher can edit',
    ]);
    expect(arrowsOf(newIndicator, 'request_changes').map(labelOf)).toEqual([
      'Reviewer: Review response (IMRG decision: Minor or major revisions needed)',
    ]);
  });

  it('resubmits to the same reviewers, leaving out the rare resubmission none of them may review', () => {
    const resubmits = arrowsOf(newIndicator, 'resubmit');

    expect(resubmits.map((arrow) => [linesOf(newIndicator, arrow.to), labelOf(arrow)])).toEqual([
      [
        ['Status: <b>Pending review</b>', 'Reviewers assigned'],
        'Publisher: Respond to revisions, then resubmit Goes back to the same reviewers',
      ],
    ]);
  });
});

describe('an update', () => {
  it('starts and ends at the published indicator', () => {
    expect(linesOf(update, update.start)).toEqual(['Status: <b>Published</b>']);
    expect(arrowsOf(update, 'start_update')).toEqual([
      expect.objectContaining({ from: update.start, lines: ['Publisher: Update indicator'] }),
    ]);
    expect(arrowsOf(update, 'publish').map(({ to }) => to)).toEqual([update.start]);
  });

  it('leaves the published indicator as it was when the draft is discarded', () => {
    const [started] = arrowsOf(update, 'start_update');

    expect(arrowsOf(update, 'discard')).toEqual([
      expect.objectContaining({ from: started?.to, to: update.start }),
    ]);
  });

  it('waits for the core team to decide before any review', () => {
    const [submitted] = arrowsOf(update, 'submit');

    expect(linesOf(update, submitted?.to ?? '')).toEqual([
      'Status: <b>Update pending decision</b>',
    ]);
    expect(update.arrows.filter(({ from }) => from === submitted?.to).map(labelOf)).toEqual([
      'Publisher: Withdraw submission',
      'Core team: Confirm update decision (IMRG review)',
      'Core team: Confirm update decision (Request revisions)',
      'Core team: Confirm update decision (Publish)',
    ]);
  });
});

describe('states drawn as one box', () => {
  const nodes = ['never_submitted', 'withdrawn', 'submitted'].map((id) => ({ id, context: {} }));
  const boxOf = (id: string) => (id === 'submitted' ? 'Pending review' : 'Incomplete');
  const submit = { step: 'submit', label: 'submit', to: 'submitted' } as const;

  it('may be drawn as one box when they lead to the same places', () => {
    const arrows = [
      { ...submit, from: 'never_submitted' },
      { ...submit, from: 'withdrawn' },
    ];

    expect(() => checkMergedStatesBehaveAlike({ nodes, arrows } as never, boxOf)).not.toThrow();
  });

  it('may not be drawn as one box when one leads somewhere the other does not', () => {
    const arrows = [
      { ...submit, from: 'never_submitted' },
      { ...submit, from: 'withdrawn' },
      { step: 'withdraw', label: 'withdraw', from: 'withdrawn', to: 'submitted' },
    ];

    expect(() => checkMergedStatesBehaveAlike({ nodes, arrows } as never, boxOf)).toThrow(
      'never_submitted and withdrawn are drawn as one box',
    );
  });
});
