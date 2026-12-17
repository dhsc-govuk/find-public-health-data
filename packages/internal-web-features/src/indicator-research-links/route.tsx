import type {
  ResearchLinksField,
  ResearchLinksFormValues,
} from '@fphd/internal-api-features/contract';
import { titleFromPage } from '@fphd/ui';

import { sectionBackLinkHandle, useSectionForm } from '../form/question-page-route.ts';
import { loadResearchLinks, submitResearchLinks } from './loader.ts';
import { ResearchLinksPage } from './page.tsx';

export const loader = loadResearchLinks;

export const action = submitResearchLinks;

export const meta = titleFromPage;

export const handle = sectionBackLinkHandle;

// After a Remove, the action's answer is the page without that link.
export function ResearchLinksRoute() {
  return <ResearchLinksPage {...useSectionForm<ResearchLinksField, ResearchLinksFormValues>()} />;
}

export default ResearchLinksRoute;
