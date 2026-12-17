import { type PolarityField, polaritySection } from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { loadIndicatorSection, saveIndicatorSection } from '../form/indicator-section.ts';
import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { PolarityPage } from './page.tsx';

export const loader = (args: LoaderFunctionArgs) => loadIndicatorSection(args, polaritySection);

export const action = (args: ActionFunctionArgs) => saveIndicatorSection(args, polaritySection);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function PolarityRoute() {
  return <PolarityPage {...useQuestionPage<PolarityField>()} />;
}

export default PolarityRoute;
