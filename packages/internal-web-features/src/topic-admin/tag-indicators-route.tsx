import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import {
  loadTagIndicators,
  submitTagIndicators,
  type TagIndicatorsFailure,
} from './indicator-loader.ts';
import { TagIndicatorsPage } from './indicator-pages.tsx';
import { indicatorsTabPath } from './paths.ts';

export const loader = loadTagIndicators;
export const action = submitTagIndicators;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  indicatorsTabPath(topic.id),
);

export function TagIndicatorsRoute() {
  const loaded = useLoaderData<typeof loader>();
  // Set after an Add, a Remove or a refused Continue: the list so far, and the choices now.
  const changed = useActionData<TagIndicatorsFailure | undefined>();

  return (
    <TagIndicatorsPage
      fieldErrors={changed?.fieldErrors}
      focus={changed?.focus}
      formError={changed?.formError}
      subtopics={changed?.choices.subtopics ?? loaded.subtopics}
      taggable={changed?.choices.taggable ?? loaded.taggable}
      topic={loaded.topic}
      values={changed?.values ?? loaded.values}
    />
  );
}

export default TagIndicatorsRoute;
