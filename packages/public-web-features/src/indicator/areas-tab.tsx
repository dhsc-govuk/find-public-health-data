import { ChartSection, FilterChip, FilterChips, GridColumn, GridRow } from '@fphd/ui';
import { Link, useLocation } from 'react-router';
import { geographyGroupLabel } from '../geography/groups.ts';
import { AgeWarning } from './age-warning.tsx';
import {
  areaColourMode,
  highlightedAreaCodes,
  highlightedAreas,
  statisticalNeighbourAreas,
  withoutHighlightedArea,
  withoutHighlightedAreas,
} from './area-comparison.ts';
import { AreaControls, AreaSortControl } from './area-controls.tsx';
import { useCompareAreaDetail } from './compare-area-detail.ts';
import type { ComparisonTabProps } from './compare-tab.tsx';
import { uncertainSegmentAge } from './data.ts';
import type { IndicatorObservation } from './loader.ts';
import { Showing, toShowing } from './showing.tsx';
import { AreaComparisonTable } from './tables/area-comparison-table.tsx';
import { IndicatorViewDownload } from './view-download.tsx';

/** The chips of the areas shown, which take focus when one is removed or all are cleared. */
const SHOWING_ID = 'indicator-compare-areas-showing';

export function CompareAreasTab({
  primary,
  areas: comparison,
  compareAreaOptions,
  compareAreaGroup,
  comparisonDisplayGroups,
  englandOnly,
  segments,
}: ComparisonTabProps & {
  /** Every series the Indicator tab keeps for the page's areas, as `seriesSegments` lists them. */
  segments: Pick<IndicatorObservation, 'dimensions'>[];
}) {
  const { detail } = primary;
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const {
    ref: detailRef,
    areas: areaOptions,
    error,
    retry,
  } = useCompareAreaDetail({
    shortId: detail.shortId,
    group: compareAreaGroup,
    areas: compareAreaOptions,
    params,
  });
  const uncertainAge = uncertainSegmentAge(comparison.segment, segments);
  const shownAreas = highlightedAreas(params, areaOptions);
  // The tab is named in the query, as the fragment names the chips rather than the tab.
  const areasTabUrl = (next: URLSearchParams) => {
    const withTab = new URLSearchParams(next);
    withTab.set('tab-indicator', 'areas');
    return toShowing(`${location.pathname}?${withTab}`, SHOWING_ID);
  };
  const comparisonPeriod = comparison.period;
  const comparisonGeography =
    compareAreaGroup === 'Local authorities'
      ? 'county and unitary authority'
      : compareAreaGroup === 'Statistical regions'
        ? 'statistical region'
        : compareAreaGroup === 'NHS regions'
          ? 'NHS region'
          : compareAreaGroup === 'Integrated care boards'
            ? 'integrated care board'
            : geographyGroupLabel(compareAreaGroup);
  return (
    <>
      <h2 className="govuk-heading-l">Compare areas</h2>
      {englandOnly ? null : (
        <p className="govuk-body">
          {detail.name} for every {comparisonGeography} in England, most recent{' '}
          {comparison.multiYear ? 'multi-year' : 'single-year'} data
          {comparisonPeriod ? ` (${comparisonPeriod})` : ''}.
        </p>
      )}
      <GridRow>
        <GridColumn width="one-quarter">
          <div ref={detailRef}>
            {error ? (
              <p className="govuk-body-s" role="status">
                Regions or statistical neighbours could not be loaded.{' '}
                <button type="button" className="fphd-link-button" onClick={retry}>
                  Try again
                </button>
              </p>
            ) : null}
            <AreaControls
              shortId={detail.shortId}
              comparedWithEngland={comparison.comparedWithEngland}
              group={compareAreaGroup}
              groups={comparisonDisplayGroups}
              areas={areaOptions}
              englandOnly={englandOnly}
            />
          </div>
        </GridColumn>
        <GridColumn width="three-quarters">
          {englandOnly ? null : (
            <Showing id={SHOWING_ID}>
              <FilterChips collapse>
                <FilterChip value={compareAreaGroup}>{compareAreaGroup}</FilterChip>
                {shownAreas.map(({ code, name }) => (
                  <FilterChip
                    key={code}
                    value={code}
                    onRemove={areasTabUrl(withoutHighlightedArea(params, areaOptions, code))}
                    removeLabel={name}
                    replace
                  >
                    {name}
                  </FilterChip>
                ))}
              </FilterChips>
              {shownAreas.length ? (
                <Link
                  className="govuk-link govuk-body-s"
                  preventScrollReset
                  replace
                  to={areasTabUrl(withoutHighlightedAreas(params))}
                >
                  Clear all
                </Link>
              ) : null}
            </Showing>
          )}
          <IndicatorViewDownload slug={detail.slug} tab="areas" />
          <AgeWarning age={uncertainAge} />
          <GridRow className="fphd-area-table-layout">
            <GridColumn width="one-half" className="fphd-area-table">
              <AreaSortControl areas={areaOptions} />
              <AreaComparisonTable
                indicator={primary}
                model={comparison}
                sort={params.get('areaSort') ?? 'descending'}
                highlighted={highlightedAreaCodes(params, areaOptions)}
                colour={areaColourMode(params.get('areaColour'), comparison.comparedWithEngland)}
                only={statisticalNeighbourAreas(params, areaOptions)}
              />
            </GridColumn>
            <GridColumn width="one-half" className="fphd-map-space">
              <h2 className="govuk-heading-s govuk-!-margin-bottom-2">Map view</h2>
              {englandOnly ? null : (
                <p className="govuk-body-s">
                  Map of {detail.name} by {geographyGroupLabel(compareAreaGroup)} in England.
                </p>
              )}
              <div className="fphd-indicator-chart fphd-indicator-chart--map">
                <ChartSection
                  id="indicator-area-map"
                  title={`${detail.name} map`}
                  description="Map visualisation"
                />
              </div>
            </GridColumn>
          </GridRow>
        </GridColumn>
      </GridRow>
    </>
  );
}
