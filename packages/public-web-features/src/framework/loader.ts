import { frameworkSummaryListSchema } from '@fphd/public-api-features/contract';
import { apiContext } from '@fphd/web-server/api-context';
import type { LoaderFunctionArgs } from 'react-router';
import { loadTopicPage } from '../topic/loader.ts';

export async function loadFrameworks({ context }: LoaderFunctionArgs) {
  const [frameworks, { listedTopics }] = await Promise.all([
    context.get(apiContext).get('/api/frameworks', frameworkSummaryListSchema),
    import('../topic/listed-topics.ts'),
  ]);
  return listedTopics(frameworks);
}

export function loadFrameworkPage(args: LoaderFunctionArgs) {
  return loadTopicPage(args, 'framework');
}
