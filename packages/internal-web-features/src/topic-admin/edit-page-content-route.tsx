import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';
import {
  loadTopicContentToEdit,
  type SaveTopicContentFailure,
  saveTopicContent,
} from './content-loader.ts';
import { EditPageContentPage } from './content-pages.tsx';
import { pageContentTabPath } from './paths.ts';

export const loader = loadTopicContentToEdit;
export const action = saveTopicContent;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ topic }) =>
  pageContentTabPath(topic.id),
);

export function EditPageContentRoute() {
  const data = useLoaderData<typeof loader>();
  // Set only when a save was rejected; the form then shows what was typed, not what is stored.
  const rejected = useActionData<SaveTopicContentFailure | undefined>();

  return (
    <EditPageContentPage
      {...data}
      content={rejected?.content}
      fieldErrors={rejected?.fieldErrors}
      formError={rejected?.formError}
      savedVersion={rejected?.version}
    />
  );
}

export default EditPageContentRoute;
