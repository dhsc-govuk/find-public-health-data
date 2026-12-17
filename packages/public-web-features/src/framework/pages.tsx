import type { FrameworkSummary } from '@fphd/public-api-features/contract';
import { TopicPage } from '../topic/page.tsx';
import { TopicsPage } from '../topic/pages.tsx';
import type { loadFrameworkPage } from './loader.ts';

export function FrameworksPage({ frameworks }: { frameworks: FrameworkSummary[] }) {
  return <TopicsPage topics={frameworks} scope="framework" />;
}

export function FrameworkPage(data: Awaited<ReturnType<typeof loadFrameworkPage>>) {
  return <TopicPage {...data} scope="framework" />;
}
