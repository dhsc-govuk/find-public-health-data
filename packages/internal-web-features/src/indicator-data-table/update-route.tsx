import { backLinkHandle, titleFromPage } from '@fphd/ui';
import { useActionData, useLoaderData } from 'react-router';

import { indicatorTaskListPath } from '../paths.ts';
import { chooseDataTableUpdate, loadDataTableUpdate } from './update-loader.ts';
import { DataTableUpdatePage } from './update-page.tsx';

export const loader = loadDataTableUpdate;

export const action = chooseDataTableUpdate;

export const meta = titleFromPage;

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ id }) =>
  indicatorTaskListPath(id),
);

export function DataTableUpdateRoute() {
  const { values } = useLoaderData<typeof loader>();
  const refused = useActionData<typeof action>();

  return (
    <DataTableUpdatePage
      fieldErrors={refused?.fieldErrors ?? {}}
      formError={refused?.formError}
      values={refused?.values ?? values}
    />
  );
}

export default DataTableUpdateRoute;
