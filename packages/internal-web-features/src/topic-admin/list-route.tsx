import { createDocumentMeta } from '@fphd/ui';
import { useLoaderData } from 'react-router';
import { loadAdminTopics } from './loader.ts';
import { TOPICS_HEADING, TopicDashboardPage } from './pages.tsx';

export const loader = loadAdminTopics;

export const meta = createDocumentMeta(TOPICS_HEADING);

export function TopicDashboardRoute() {
  const { topics, notification } = useLoaderData<typeof loader>();
  return <TopicDashboardPage notification={notification} topics={topics} />;
}

export default TopicDashboardRoute;
