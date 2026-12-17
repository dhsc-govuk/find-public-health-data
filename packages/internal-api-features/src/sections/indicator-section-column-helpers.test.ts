import { describe, it } from 'vitest';

import { justificationsSection, otherCommentsSection } from '../contract.ts';
import { yesNoDetailColumns } from './indicator-section-column-helpers.ts';

// Checked by the typecheck: each @ts-expect-error fails it if the call compiles.
describe('yesNoDetailColumns', () => {
  it('needs a question for every yes/no column', () => {
    yesNoDetailColumns(
      justificationsSection,
      // @ts-expect-error hasAutomation is no question's answer
      [{ answer: 'hasExclusions', detail: 'exclusionsDetail', detailRequired: 'x' }],
    );
    // @ts-expect-error hasReviewerComments is no question's answer
    yesNoDetailColumns(otherCommentsSection, []);
  });

  it('takes a yes/no column alone as an answer and a text column alone as details', () => {
    yesNoDetailColumns(justificationsSection, [
      // @ts-expect-error ciMethodJustification is a text column
      { answer: 'ciMethodJustification', detail: 'dataSourcesJustification', detailRequired: 'x' },
      { answer: 'hasExclusions', detail: 'exclusionsDetail', detailRequired: 'x' },
      { answer: 'hasAutomation', detail: 'automationDetail', detailRequired: 'x' },
    ]);
    yesNoDetailColumns(otherCommentsSection, [
      // @ts-expect-error hasReviewerComments is a yes/no column
      { answer: 'hasReviewerComments', detail: 'hasReviewerComments', detailRequired: 'x' },
    ]);
  });
});
