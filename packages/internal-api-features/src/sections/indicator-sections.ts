import type { RequestAuthenticator } from '@fphd/api-server';
import { Router } from 'express';

import {
  agesSection,
  benchmarkingSection,
  calculationSection,
  definitionAndRationaleSection,
  formatAndSourcesSection,
  justificationsSection,
  otherCommentsSection,
  otherNotesAndCaveatsSection,
  periodTypeSection,
  polaritySection,
  qaConfirmationSection,
  researchLinksSection,
  sexGenderAndEthnicitySection,
  updateFrequencySection,
  updateSummarySection,
  varianceAndQualitySection,
} from '../contract.ts';
import type { InternalRepositories } from '../repositories.ts';
import {
  calculationColumns,
  confidenceIntervalsColumns,
  definitionAndRationaleColumns,
  justificationsColumns,
  otherCommentsColumns,
  otherNotesAndCaveatsColumns,
  periodTypeColumns,
  polarityColumns,
  publishingDateColumns,
  qaConfirmationColumns,
  sexGenderAndEthnicityColumns,
  updateFrequencyColumns,
  updateSummaryColumns,
  valueTypeAndUnitsColumns,
  varianceAndQualityColumns,
} from './indicator-section-columns.ts';
import {
  agesColumns,
  benchmarkingColumns,
  formatAndSourcesColumns,
  researchLinksColumns,
  taggingColumns,
} from './indicator-section-list-columns.ts';
import { indicatorSectionRouter } from './indicator-section-router.ts';
import {
  calculationDraftContext,
  confidenceIntervalsServerSection,
  formatAndSourcesServerSection,
  publishingDateDraftContext,
  publishingDateServerSection,
  qaConfirmationDraftContext,
  researchLinksDraftContext,
  taggingServerSection,
  valueTypeAndUnitsServerSection,
} from './indicator-section-validators.ts';

/** GET and PUT for every section of a draft; `now` is the clock for the publishing date's notice. */
export function indicatorSectionsRouter(
  {
    indicators,
    ciMethods,
    tags,
    dataProviders,
    valueTypesAndUnits,
  }: Pick<
    InternalRepositories,
    'indicators' | 'ciMethods' | 'tags' | 'dataProviders' | 'valueTypesAndUnits'
  >,
  session: RequestAuthenticator,
  now: () => Date = () => new Date(),
): Router {
  return Router().use(
    indicatorSectionRouter(
      indicators,
      session,
      definitionAndRationaleSection,
      definitionAndRationaleColumns,
    ),
    indicatorSectionRouter(indicators, session, polaritySection, polarityColumns),
    indicatorSectionRouter(
      indicators,
      session,
      formatAndSourcesServerSection(formatAndSourcesSection, dataProviders),
      formatAndSourcesColumns,
    ),
    indicatorSectionRouter(
      indicators,
      session,
      calculationSection,
      calculationColumns,
      calculationDraftContext,
    ),
    indicatorSectionRouter(
      indicators,
      session,
      confidenceIntervalsServerSection(ciMethods),
      confidenceIntervalsColumns,
    ),
    indicatorSectionRouter(indicators, session, updateFrequencySection, updateFrequencyColumns),
    indicatorSectionRouter(indicators, session, periodTypeSection, periodTypeColumns),
    indicatorSectionRouter(
      indicators,
      session,
      valueTypeAndUnitsServerSection(valueTypesAndUnits),
      valueTypeAndUnitsColumns,
    ),
    indicatorSectionRouter(
      indicators,
      session,
      otherNotesAndCaveatsSection,
      otherNotesAndCaveatsColumns,
    ),
    indicatorSectionRouter(
      indicators,
      session,
      // The section is judged by the draft's context, which knows whether it is an update.
      publishingDateServerSection(now, false),
      publishingDateColumns,
      publishingDateDraftContext(now),
    ),
    indicatorSectionRouter(
      indicators,
      session,
      varianceAndQualitySection,
      varianceAndQualityColumns,
    ),
    indicatorSectionRouter(indicators, session, justificationsSection, justificationsColumns),
    indicatorSectionRouter(indicators, session, otherCommentsSection, otherCommentsColumns),
    indicatorSectionRouter(indicators, session, benchmarkingSection, benchmarkingColumns),
    indicatorSectionRouter(
      indicators,
      session,
      sexGenderAndEthnicitySection,
      sexGenderAndEthnicityColumns,
    ),
    indicatorSectionRouter(indicators, session, agesSection, agesColumns),
    indicatorSectionRouter(indicators, session, taggingServerSection(tags), taggingColumns),
    indicatorSectionRouter(
      indicators,
      session,
      researchLinksSection,
      researchLinksColumns,
      researchLinksDraftContext,
    ),
    indicatorSectionRouter(indicators, session, updateSummarySection, updateSummaryColumns),
    indicatorSectionRouter(
      indicators,
      session,
      qaConfirmationSection,
      qaConfirmationColumns,
      qaConfirmationDraftContext,
    ),
  );
}
