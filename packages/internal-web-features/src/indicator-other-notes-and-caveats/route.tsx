import {
  type OtherNotesAndCaveatsField,
  otherNotesAndCaveatsSection,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { loadIndicatorSection, saveIndicatorSection } from '../form/indicator-section.ts';
import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { OtherNotesAndCaveatsPage } from './page.tsx';

export const loader = (args: LoaderFunctionArgs) =>
  loadIndicatorSection(args, otherNotesAndCaveatsSection);

export const action = (args: ActionFunctionArgs) =>
  saveIndicatorSection(args, otherNotesAndCaveatsSection);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function OtherNotesAndCaveatsRoute() {
  return <OtherNotesAndCaveatsPage {...useQuestionPage<OtherNotesAndCaveatsField>()} />;
}

export default OtherNotesAndCaveatsRoute;
