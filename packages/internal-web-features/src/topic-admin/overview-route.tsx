import { backLinkHandle, formatDocumentTitle } from '@fphd/ui';
import { type MetaFunction, useLoaderData } from 'react-router';
import { loadAdminTopic, publishTopic } from './loader.ts';
import { TopicOverviewPage, topicOverviewHeading } from './pages.tsx';
import { TOPICS_ADMIN_PATH } from './paths.ts';

export const loader = loadAdminTopic;
export const action = publishTopic;

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  { title: formatDocumentTitle(topicOverviewHeading(loaderData)) },
];

export const handle = backLinkHandle(TOPICS_ADMIN_PATH, 'Back to topics');

export function TopicOverviewRoute() {
  const { topic, indicators, taggedCount, search, pageContent, notification } =
    useLoaderData<typeof loader>();
  return (
    <TopicOverviewPage
      indicators={indicators}
      notification={notification}
      pageContent={pageContent}
      search={search}
      taggedCount={taggedCount}
      topic={topic}
    />
  );
}

export default TopicOverviewRoute;
