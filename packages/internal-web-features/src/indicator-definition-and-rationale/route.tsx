import {
  type DefinitionAndRationaleField,
  definitionAndRationaleSection,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { loadIndicatorSection, saveIndicatorSection } from '../form/indicator-section.ts';
import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { DefinitionAndRationalePage } from './page.tsx';

export const loader = (args: LoaderFunctionArgs) =>
  loadIndicatorSection(args, definitionAndRationaleSection);

export const action = (args: ActionFunctionArgs) =>
  saveIndicatorSection(args, definitionAndRationaleSection);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function DefinitionAndRationaleRoute() {
  return <DefinitionAndRationalePage {...useQuestionPage<DefinitionAndRationaleField>()} />;
}

export default DefinitionAndRationaleRoute;
