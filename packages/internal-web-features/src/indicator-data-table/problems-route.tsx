import { backLinkHandle, createDocumentMeta } from '@fphd/ui';
import { useLoaderData } from 'react-router';

import { indicatorDataTablePath } from '../paths.ts';
import { loadDataTableProblems } from './loader.ts';
import { DataTableProblemsPage, PROBLEMS_HEADING } from './pages.tsx';

export const loader = loadDataTableProblems;

export const meta = createDocumentMeta(PROBLEMS_HEADING);

export const handle = backLinkHandle<Awaited<ReturnType<typeof loader>>>(({ id, updateKinds }) =>
  indicatorDataTablePath(id, updateKinds),
);

export function DataTableProblemsRoute() {
  return <DataTableProblemsPage {...useLoaderData<typeof loader>()} />;
}

export default DataTableProblemsRoute;
