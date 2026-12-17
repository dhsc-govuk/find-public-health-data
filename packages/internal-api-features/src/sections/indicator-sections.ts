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
import { createIndicatorSectionRouter } from './indicator-section-router.ts';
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
    createIndicatorSectionRouter(
      indicators,
      session,
      definitionAndRationaleSection,
      definitionAndRationaleColumns,
    ),
    createIndicatorSectionRouter(indicators, session, polaritySection, polarityColumns),
    createIndicatorSectionRouter(
      indicators,
      session,
      formatAndSourcesServerSection(formatAndSourcesSection, dataProviders),
      formatAndSourcesColumns,
    ),
    createIndicatorSectionRouter(
      indicators,
      session,
      calculationSection,
      calculationColumns,
      calculationDraftContext,
    ),
    createIndicatorSectionRouter(
      indicators,
      session,
      confidenceIntervalsServerSection(ciMethods),
      confidenceIntervalsColumns,
    ),
    createIndicatorSectionRouter(
      indicators,
      session,
      updateFrequencySection,
      updateFrequencyColumns,
    ),
    createIndicatorSectionRouter(indicators, session, periodTypeSection, periodTypeColumns),
    createIndicatorSectionRouter(
      indicators,
      session,
      valueTypeAndUnitsServerSection(valueTypesAndUnits),
      valueTypeAndUnitsColumns,
    ),
    createIndicatorSectionRouter(
      indicators,
      session,
      otherNotesAndCaveatsSection,
      otherNotesAndCaveatsColumns,
    ),
    createIndicatorSectionRouter(
      indicators,
      session,
      // The section is judged by the draft's context, which knows whether it is an update.
      publishingDateServerSection(now, false),
      publishingDateColumns,
      publishingDateDraftContext(now),
    ),
    createIndicatorSectionRouter(
      indicators,
      session,
      varianceAndQualitySection,
      varianceAndQualityColumns,
    ),
    createIndicatorSectionRouter(indicators, session, justificationsSection, justificationsColumns),
    createIndicatorSectionRouter(indicators, session, otherCommentsSection, otherCommentsColumns),
    createIndicatorSectionRouter(indicators, session, benchmarkingSection, benchmarkingColumns),
    createIndicatorSectionRouter(
      indicators,
      session,
      sexGenderAndEthnicitySection,
      sexGenderAndEthnicityColumns,
    ),
    createIndicatorSectionRouter(indicators, session, agesSection, agesColumns),
    createIndicatorSectionRouter(indicators, session, taggingServerSection(tags), taggingColumns),
    createIndicatorSectionRouter(
      indicators,
      session,
      researchLinksSection,
      researchLinksColumns,
      researchLinksDraftContext,
    ),
    createIndicatorSectionRouter(indicators, session, updateSummarySection, updateSummaryColumns),
    createIndicatorSectionRouter(
      indicators,
      session,
      qaConfirmationSection,
      qaConfirmationColumns,
      qaConfirmationDraftContext,
    ),
  );
}
