import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import { loadAdminSubtopic, type SaveTopicFailure, saveSubtopic } from './loader.ts';
import { RenameSubtopicPage } from './pages.tsx';
import { subtopicsTabPath } from './paths.ts';

export const loader = loadAdminSubtopic;
export const action = saveSubtopic;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  subtopicsTabPath(topic.id),
);

export function RenameSubtopicRoute() {
  const { subtopic } = useLoaderData<typeof loader>();
  // Set only when a rename was rejected; the form then shows what was typed, not what is stored.
  const rejected = useActionData<SaveTopicFailure | undefined>();

  return (
    <RenameSubtopicPage
      fieldErrors={rejected?.fieldErrors}
      formError={rejected?.formError}
      subtopic={subtopic}
      values={rejected?.values}
      version={rejected?.version}
    />
  );
}

export default RenameSubtopicRoute;
