import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData } from 'react-router';
import { createSubtopic, loadTopicForNewSubtopic, type SaveTopicFailure } from './loader.ts';
import { NewSubtopicPage } from './pages.tsx';
import { subtopicsTabPath } from './paths.ts';

export const loader = loadTopicForNewSubtopic;
export const action = createSubtopic;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  subtopicsTabPath(topic.id),
);

export function NewSubtopicRoute() {
  const rejected = useActionData<SaveTopicFailure | undefined>();

  return (
    <NewSubtopicPage
      fieldErrors={rejected?.fieldErrors}
      formError={rejected?.formError}
      values={rejected?.values}
    />
  );
}

export default NewSubtopicRoute;
