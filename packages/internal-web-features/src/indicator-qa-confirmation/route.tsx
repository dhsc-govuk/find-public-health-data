import type { QaConfirmationField } from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import { useLoaderData } from 'react-router';

import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { loadQaConfirmation, saveQaConfirmation } from './loader.ts';
import { QaConfirmationPage } from './page.tsx';

export const loader = loadQaConfirmation;

export const action = saveQaConfirmation;

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function QaConfirmationRoute() {
  const { isUpdate } = useLoaderData<typeof loader>();

  return <QaConfirmationPage {...useQuestionPage<QaConfirmationField>()} isUpdate={isUpdate} />;
}

export default QaConfirmationRoute;
