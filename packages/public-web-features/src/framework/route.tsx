import { formatDocumentTitle } from '@fphd/ui';
import { type MetaFunction, type ShouldRevalidateFunctionArgs, useLoaderData } from 'react-router';
import { topicDataKey } from '../topic/filters.ts';
import { loadFrameworkPage } from './loader.ts';
import { FrameworkPage } from './pages.tsx';

export const loader = loadFrameworkPage;
export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  { title: formatDocumentTitle(loaderData?.topic.title ?? 'Framework') },
];

export function shouldRevalidate({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs) {
  return topicDataKey(currentUrl, 'framework') !== topicDataKey(nextUrl, 'framework');
}

export function FrameworkRoute() {
  return <FrameworkPage {...useLoaderData<typeof loader>()} />;
}

export default FrameworkRoute;
