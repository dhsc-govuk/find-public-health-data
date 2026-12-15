import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import {
  type HighlightIndicatorFailure,
  loadTaggedIndicator,
  setIndicatorHighlight,
} from './indicator-loader.ts';
import { HighlightIndicatorPage } from './indicator-pages.tsx';
import { indicatorsTabPath } from './paths.ts';

export const loader = loadTaggedIndicator;
export const action = setIndicatorHighlight;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  indicatorsTabPath(topic.id),
);

export function HighlightIndicatorRoute() {
  const { indicator } = useLoaderData<typeof loader>();
  // Set only when Continue was pressed with neither answer chosen.
  const rejected = useActionData<HighlightIndicatorFailure | undefined>();

  return <HighlightIndicatorPage error={rejected?.fieldErrors.highlight} indicator={indicator} />;
}

export default HighlightIndicatorRoute;
