import {
  type UpdateFrequencyField,
  updateFrequencySection,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { loadIndicatorSection, saveIndicatorSection } from '../form/indicator-section.ts';
import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { UpdateFrequencyPage } from './page.tsx';

export const loader = (args: LoaderFunctionArgs) =>
  loadIndicatorSection(args, updateFrequencySection);

export const action = (args: ActionFunctionArgs) =>
  saveIndicatorSection(args, updateFrequencySection);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function UpdateFrequencyRoute() {
  return <UpdateFrequencyPage {...useQuestionPage<UpdateFrequencyField>()} />;
}

export default UpdateFrequencyRoute;
