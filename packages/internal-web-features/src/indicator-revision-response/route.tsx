import { titleFromPage } from '@fphd/ui';
import { useLoaderData } from 'react-router';

import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import type { RevisionResponseField } from './field.ts';
import { loadRevisionResponse, type RevisionResponseData, saveRevisionResponse } from './loader.ts';
import { RevisionResponsePage } from './page.tsx';

export const loader = loadRevisionResponse;

export const action = saveRevisionResponse;

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function RevisionResponseRoute() {
  const { clarificationRequest } = useLoaderData<RevisionResponseData>();

  return (
    <RevisionResponsePage
      clarificationRequest={clarificationRequest}
      {...useQuestionPage<RevisionResponseField>()}
    />
  );
}

export default RevisionResponseRoute;
