import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import { loadAdminTopicToEdit, type SaveTopicFailure, saveTopic } from './loader.ts';
import { RenameTopicPage } from './pages.tsx';
import { topicOverviewPath } from './paths.ts';

export const loader = loadAdminTopicToEdit;
export const action = saveTopic;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  topicOverviewPath(topic.id),
);

export function RenameTopicRoute() {
  const { topic } = useLoaderData<typeof loader>();
  // Set only when a rename was rejected; the form then shows what was typed, not what is stored.
  const rejected = useActionData<SaveTopicFailure | undefined>();

  return (
    <RenameTopicPage
      fieldErrors={rejected?.fieldErrors}
      formError={rejected?.formError}
      topic={topic}
      values={rejected?.values}
      version={rejected?.version}
    />
  );
}

export default RenameTopicRoute;
