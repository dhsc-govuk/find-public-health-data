import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import { changeTopicStatus, loadTopicStatusChange, type StatusChangeFailure } from './loader.ts';
import { StatusChangePage } from './pages.tsx';
import { topicOverviewPath } from './paths.ts';

export const loader = loadTopicStatusChange('unretire');
export const action = changeTopicStatus('unretire');

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  topicOverviewPath(topic.id),
);

export function UnretireTopicRoute() {
  const { topic } = useLoaderData<typeof loader>();
  // Set only when Continue was pressed with neither answer chosen.
  const rejected = useActionData<StatusChangeFailure | undefined>();

  return <StatusChangePage change="unretire" error={rejected?.fieldErrors.confirm} topic={topic} />;
}

export default UnretireTopicRoute;
