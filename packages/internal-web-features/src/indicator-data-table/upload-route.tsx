import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';

import { indicatorDataTableUpdatePath, indicatorTaskListPath } from '../paths.ts';
import { type DataTableUploadFailure, loadDataTableUpload, uploadDataTable } from './loader.ts';
import { UploadDataTablePage } from './pages.tsx';

export const loader = loadDataTableUpload;

export const action = uploadDataTable;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ id, updateKinds }) =>
  updateKinds.length === 0
    ? indicatorTaskListPath(id)
    : indicatorDataTableUpdatePath(id, updateKinds),
);

export function UploadDataTableRoute() {
  const { id, updateKinds } = useLoaderData<typeof loader>();
  const refused = useActionData<DataTableUploadFailure | undefined>();

  return (
    <UploadDataTablePage
      fieldErrors={refused?.fieldErrors}
      formError={refused?.formError}
      id={id}
      updateKinds={updateKinds}
    />
  );
}

export default UploadDataTableRoute;
