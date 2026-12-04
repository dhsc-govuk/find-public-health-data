import { feedbackMailboxContext } from '@fphd/web-server/feedback-mailbox-context';
import type { LoaderFunctionArgs } from 'react-router';

/** The mailbox the phase banner gives, which the data table guidance names for questions. */
export function loadPublisherGuidance({ context }: LoaderFunctionArgs) {
  return { feedbackMailbox: context.get(feedbackMailboxContext) };
}
