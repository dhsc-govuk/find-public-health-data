import { z } from '@fphd/config/zod';

import {
  type IndicatorSection,
  indicatorSectionAnswersSchema,
  indicatorSectionResponseSchema,
  textSection,
} from './indicator-section-contract.ts';

const fields = z.enum(['qaConfirmed']);

export type QaConfirmationField = z.infer<typeof fields>;

/**
 * Whether a team member has done a QA check of the draft. The checkbox sends "yes" when it is
 * ticked and nothing otherwise, and an unticked box saves the check as not done.
 */
const schema = z.object({ qaConfirmed: z.enum(['', 'yes']) });

export type QaConfirmation = z.infer<typeof schema>;

export const qaConfirmationSection: IndicatorSection<QaConfirmationField, QaConfirmation> =
  textSection({ key: 'qa-confirmation', fields, schema });

/**
 * The section's answers, their version, whether the draft updates a live indicator, and why the
 * signed-in user may not change the box, or null when they may.
 */
export const qaConfirmationResponseSchema = indicatorSectionResponseSchema(
  indicatorSectionAnswersSchema(fields),
).extend({ isUpdate: z.boolean(), changeRefusal: z.string().nullable() });

/** The refusal of a tick from someone outside the team that owns the indicator. */
export const QA_BY_OUTSIDER_MESSAGE =
  'Only a member of the team that owns this indicator can do the QA check';

/** The refusal of a tick from the publisher who created the draft, a new indicator or an update. */
export function qaByCreatorMessage(isUpdate: boolean): string {
  return `You created this ${isUpdate ? 'update' : 'indicator'}, so a different team member must do the QA check`;
}
