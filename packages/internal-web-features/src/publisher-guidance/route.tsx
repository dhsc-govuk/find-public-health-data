import { backLinkHandle, createDocumentMeta } from '@fphd/ui';
import { useLoaderData } from 'react-router';

import { DASHBOARD_PATH } from '../dashboard/paths.ts';
import { loadPublisherGuidance } from './loader.ts';
import { PUBLISHER_GUIDANCE_TITLE, PublisherGuidancePage } from './page.tsx';

export const loader = loadPublisherGuidance;

export const meta = createDocumentMeta(PUBLISHER_GUIDANCE_TITLE);

export const handle = backLinkHandle(DASHBOARD_PATH, 'Back to indicators');

export function PublisherGuidanceRoute() {
  const { feedbackMailbox } = useLoaderData<typeof loader>();

  return <PublisherGuidancePage feedbackMailbox={feedbackMailbox} />;
}

export default PublisherGuidanceRoute;
