import type {
  SexGenderAndEthnicityField,
  SexGenderAndEthnicityFormValues,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';

import { taskListBackLinkHandle, useQuestionPage } from '../form/question-page-route.ts';
import { loadSexGenderAndEthnicity, submitSexGenderAndEthnicity } from './loader.ts';
import { SexGenderAndEthnicityPage } from './page.tsx';

export const loader = loadSexGenderAndEthnicity;

export const action = submitSexGenderAndEthnicity;

export const meta = titleFromPage;

export const handle = taskListBackLinkHandle;

export function SexGenderAndEthnicityRoute() {
  return (
    <SexGenderAndEthnicityPage
      {...useQuestionPage<SexGenderAndEthnicityField, SexGenderAndEthnicityFormValues>()}
    />
  );
}

export default SexGenderAndEthnicityRoute;
