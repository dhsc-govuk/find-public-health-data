import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import { loadAdminSubtopic, type RemoveSubtopicFailure, removeSubtopic } from './loader.ts';
import { RemoveSubtopicPage } from './pages.tsx';
import { subtopicsTabPath } from './paths.ts';

export const loader = loadAdminSubtopic;
export const action = removeSubtopic;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  subtopicsTabPath(topic.id),
);

export function RemoveSubtopicRoute() {
  const { subtopic } = useLoaderData<typeof loader>();
  // Set only when Continue was pressed with neither answer chosen.
  const rejected = useActionData<RemoveSubtopicFailure | undefined>();

  return <RemoveSubtopicPage error={rejected?.fieldErrors.remove} subtopic={subtopic} />;
}

export default RemoveSubtopicRoute;
