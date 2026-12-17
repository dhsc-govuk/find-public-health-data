import {
  type JustificationsField,
  justificationsSection,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { loadIndicatorSection, saveIndicatorSection } from '../form/indicator-section.ts';
import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { JustificationsPage } from './page.tsx';

export const loader = (args: LoaderFunctionArgs) =>
  loadIndicatorSection(args, justificationsSection);

export const action = (args: ActionFunctionArgs) =>
  saveIndicatorSection(args, justificationsSection);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function JustificationsRoute() {
  return <JustificationsPage {...useQuestionPage<JustificationsField>()} />;
}

export default JustificationsRoute;
