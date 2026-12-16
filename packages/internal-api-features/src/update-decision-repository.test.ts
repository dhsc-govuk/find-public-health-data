import { recordedUpdateDecisions } from '@fphd/internal-workflow';
import { INDICATOR_STEPS } from '@fphd/utils/indicator-step';
import { UPDATE_DECISIONS } from '@fphd/utils/update-decision';
import { describe, expect, it } from 'vitest';

import { DECISION_STEPS } from './update-decision-repository.ts';

describe('DECISION_STEPS', () => {
  it.each(INDICATOR_STEPS)('matches the decisions the step table says %s records', (step) => {
    const taken = UPDATE_DECISIONS.filter((decision) => DECISION_STEPS[decision] === step);
    expect(taken).toEqual([...recordedUpdateDecisions(step)]);
  });
});
