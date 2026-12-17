import type { AgesFormValues, AgesPageField } from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';

import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { loadAges, submitAges } from './loader.ts';
import { AgesPage } from './page.tsx';

export const loader = loadAges;

export const action = submitAges;

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

// After Add or a remove, the action's answer is the page with its ranges changed.
export function AgesRoute() {
  return <AgesPage {...useQuestionPage<AgesPageField, AgesFormValues>()} />;
}

export default AgesRoute;
