import {
  type ValueTypeAndUnitsField,
  valueTypeAndUnitsSection,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';
import { type ActionFunctionArgs, useLoaderData } from 'react-router';

import { saveIndicatorSection } from '../form/indicator-section.ts';
import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { loadValueTypeAndUnits } from './loader.ts';
import { ValueTypeAndUnitsPage } from './page.tsx';

export const loader = loadValueTypeAndUnits;

// The form checks that a value type is chosen; the API checks that it offers it.
export const action = (args: ActionFunctionArgs) =>
  saveIndicatorSection(args, valueTypeAndUnitsSection);

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function ValueTypeAndUnitsRoute() {
  const { valueTypes } = useLoaderData<typeof loader>();
  const form = useQuestionPage<ValueTypeAndUnitsField>();

  return <ValueTypeAndUnitsPage {...form} valueTypes={valueTypes} />;
}

export default ValueTypeAndUnitsRoute;
