import { formatDocumentTitle } from '@fphd/ui';
import { type MetaFunction, type ShouldRevalidateFunctionArgs, useLoaderData } from 'react-router';
import { loadGeographyPage } from './detail-loader.ts';
import { GeographyPage } from './detail-page.tsx';

export const loader = loadGeographyPage;

export function shouldRevalidate({ currentUrl, nextUrl }: ShouldRevalidateFunctionArgs) {
  return (
    currentUrl.pathname !== nextUrl.pathname ||
    ['tier', 'sort', 'page', 'q'].some(
      (key) => currentUrl.searchParams.get(key) !== nextUrl.searchParams.get(key),
    )
  );
}

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  {
    title: formatDocumentTitle(
      loaderData ? `${loaderData.area.name} (${loaderData.area.type})` : 'Geography',
    ),
  },
];

export default function GeographyRoute() {
  return <GeographyPage {...useLoaderData<typeof loader>()} />;
}
