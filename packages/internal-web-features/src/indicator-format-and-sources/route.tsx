import { titleFromPage } from '@fphd/ui';
import { type ActionFunctionArgs, useLoaderData } from 'react-router';

import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import type { FormatAndSourcesPageFormField, FormatAndSourcesPageValues } from './form.ts';
import { loadFormatAndSources, submitFormatAndSources } from './loader.ts';
import { FormatAndSourcesPage } from './page.tsx';

export const loader = loadFormatAndSources;

export const action = (args: ActionFunctionArgs) => submitFormatAndSources(args);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

// After Show sources, an Add or a Remove, the action's answer is the page with its lists changed.
export function FormatAndSourcesRoute() {
  const { providers } = useLoaderData<typeof loader>();

  return (
    <FormatAndSourcesPage
      providers={providers}
      {...useQuestionPage<FormatAndSourcesPageFormField, FormatAndSourcesPageValues>()}
    />
  );
}

export default FormatAndSourcesRoute;
