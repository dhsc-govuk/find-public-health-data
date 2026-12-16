import type { IndicatorStep } from '@fphd/utils/indicator-step';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { workflowGraph } from './indicator-workflow-diagram.ts';

// The step whose `startsSubmission` the table is made to forget, so the step keeps the latest
// submission's decision rather than clearing it.
const forgotten = vi.hoisted(() => ({ step: undefined as IndicatorStep | undefined }));

vi.mock('./indicator-workflow.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('./indicator-workflow.ts')>();
  return {
    ...original,
    updateDecisionsAfter: (...args: Parameters<typeof original.updateDecisionsAfter>) => {
      const [context, step] = args;
      return step === forgotten.step
        ? [context.latestUpdateDecision]
        : original.updateDecisionsAfter(...args);
    },
  };
});

afterEach(() => {
  forgotten.step = undefined;
});

describe('workflowGraph when one diagram state would stand for contexts that behave differently', () => {
  it('draws the update diagram from the real table', () => {
    expect(() => workflowGraph('live')).not.toThrow();
  });

  // The withdrawn state is reached with no decision and with `imrg_review`, and the
  // changes-requested state with `request_revisions` and `imrg_review`. Neither reads the decision.
  // A submission step that kept it would lead from each to two different submitted states.
  it.each([
    [
      'submit',
      'submit from draft_unlocked_withdrawn leads to both draft_locked_submitted_none and ' +
        'draft_locked_submitted_imrg_review',
    ],
    ['resubmit', 'resubmit from draft_unlocked_changes_requested leads to both'],
  ] as const)('throws when %s keeps the decision', (step, message) => {
    forgotten.step = step;
    expect(() => workflowGraph('live')).toThrow(message);
  });
});
