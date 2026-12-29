import { createDocumentMeta } from '@fphd/ui';
import { useLoaderData } from 'react-router';
import { loadFrameworks } from './loader.ts';
import { FrameworksPage } from './pages.tsx';

export { shouldRevalidate } from '../topic/list-route.tsx';
export const loader = loadFrameworks;
export const meta = createDocumentMeta('Frameworks and programmes');

export function FrameworksRoute() {
  return <FrameworksPage frameworks={useLoaderData<typeof loader>()} />;
}

export default FrameworksRoute;
