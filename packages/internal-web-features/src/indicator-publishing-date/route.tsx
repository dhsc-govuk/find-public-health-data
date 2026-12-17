import {
  type PublishingDateField,
  publishingDateSection,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import { type ActionFunctionArgs, useLoaderData } from 'react-router';

import { saveIndicatorSection } from '../form/indicator-section.ts';
import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { publishingDateControlNames } from '../publishing-date-form.ts';
import { loadPublishingDate } from './loader.ts';
import { PublishingDatePage } from './page.tsx';

export const loader = loadPublishingDate;

// The form checks the date and time are real and a fast-tracked indicator has a reason. The API
// checks the date is at least 8 weeks from today for a new indicator, or 4 for an update, unless
// it is fast-tracked, and that the time exists in UK time on it.
export const action = (args: ActionFunctionArgs) =>
  saveIndicatorSection(args, publishingDateSection, publishingDateControlNames);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function PublishingDateRoute() {
  const { isUpdate } = useLoaderData<typeof loader>();

  return <PublishingDatePage {...useQuestionPage<PublishingDateField>()} isUpdate={isUpdate} />;
}

export default PublishingDateRoute;
