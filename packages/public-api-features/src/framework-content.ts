import type { z } from '@fphd/config/zod';
import type { frameworkDetailSchema } from './contract.ts';

/**
 * The frameworks and programmes the public site has pages for, in the order the index lists them.
 * A description is Markdown, as a topic's is, and the index shows its first paragraph.
 */
export const frameworkContent: Record<string, z.input<typeof frameworkDetailSchema>> = {
  'public-health-outcomes': {
    slug: 'public-health-outcomes',
    classificationSlug: 'framework-public-health-outcomes-framework',
    title: 'Public Health Outcomes Framework',
    description: `The Public Health Outcomes Framework (PHOF) sets out a vision for public health: to improve and protect the nation's health and improve the health of the poorest fastest.\n\nIt focuses on two high level outcomes: increased healthy life expectancy, and reduced differences in life expectancy and healthy life expectancy between communities. Overarching indicators focus on these outcomes and supporting indicators are grouped into 4 domains: the wider determinants of health, health improvement, health protection, and healthcare and premature mortality.`,
  },
  'local-outcomes-health-and-wellbeing-domain': {
    slug: 'local-outcomes-health-and-wellbeing-domain',
    classificationSlug: 'framework-local-outcomes-framework-health-and-wellbeing-domain',
    title: 'Local Outcomes Framework',
    description:
      'The Local Outcomes Framework focuses on the most important outcomes to raise living standards across England. FPHD contains indicators relevant to the health and wellbeing domain of the Local Outcomes Framework.',
  },
};
