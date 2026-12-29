import type { PeriodTypeField, PeriodTypeFormValues } from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';

import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { loadPeriodType, submitPeriodType } from './loader.ts';
import { PeriodTypePage } from './page.tsx';

export const loader = loadPeriodType;

export const action = submitPeriodType;

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function PeriodTypeRoute() {
  return <PeriodTypePage {...useQuestionPage<PeriodTypeField, PeriodTypeFormValues>()} />;
}

export default PeriodTypeRoute;
