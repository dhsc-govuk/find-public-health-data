import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import {
  loadTaggedIndicator,
  type UntagIndicatorFailure,
  untagIndicator,
} from './indicator-loader.ts';
import { UntagIndicatorPage } from './indicator-pages.tsx';
import { indicatorsTabPath } from './paths.ts';

export const loader = loadTaggedIndicator;
export const action = untagIndicator;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  indicatorsTabPath(topic.id),
);

export function UntagIndicatorRoute() {
  const { indicator } = useLoaderData<typeof loader>();
  // Set only when Continue was pressed with neither answer chosen.
  const rejected = useActionData<UntagIndicatorFailure | undefined>();

  return <UntagIndicatorPage error={rejected?.fieldErrors.untag} indicator={indicator} />;
}

export default UntagIndicatorRoute;
