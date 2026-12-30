import { Link } from 'react-router';
import { SectionError } from '../data-section.tsx';
import { TrendCounts } from '../topic/trend-counts.tsx';
import type { GeographyPageData } from './detail-loader.ts';
import { areaTypePlural } from './groups.ts';
import { InterestSection } from './interest.tsx';
import { geographyHref } from './links.ts';
import type { GeographyOverview } from './overview-loader.ts';
import { PopulationPyramid } from './population-pyramid.tsx';
import { PopulationTable } from './population-table.tsx';

export function Overview({
  area,
  overview: { trends, interest, population, neighbours },
}: {
  area: GeographyPageData['area'];
  overview: GeographyOverview;
}) {
  const { name, code, council } = area;
  const dataTab = (sort?: string) =>
    `${geographyHref(code)}?${new URLSearchParams({
      ...(council === 'lower' ? { tier: 'lower' } : {}),
      'tab-geography': 'data',
      ...(sort ? { sort } : {}),
    })}#geography-data`;
  return (
    <>
      {trends === undefined ? (
        <SectionError label="Indicator trends" />
      ) : (
        <h2 className="govuk-heading-l">
          {name} has {trends.total} {trends.total === 1 ? 'indicator' : 'indicators'} in total
        </h2>
      )}
      {trends && trends.total > 0 ? (
        <>
          <p className="govuk-body">In {name}, the trend over the last 5 reporting periods is:</p>
          <TrendCounts sortedHref={dataTab} trends={trends} />
          <p className="govuk-body govuk-!-margin-bottom-8">
            <Link className="govuk-link" to={dataTab()}>
              View all indicators for {name}
            </Link>
          </p>
        </>
      ) : null}
      {interest === undefined ? (
        <SectionError label="Indicators of interest" />
      ) : interest && trends?.total !== 0 ? (
        <InterestSection area={area} interest={interest} plural={areaTypePlural(code, council)} />
      ) : null}
      <h2 className="govuk-heading-l">Demographic information for {name}</h2>
      <h3 className="govuk-heading-m" id="geo-population-pyramid-heading">
        {population?.title ?? 'Population'} by age and sex
      </h3>
      {population === undefined ? (
        <SectionError label="Population by age and sex" />
      ) : population ? (
        <div className="fphd-population">
          <p className="govuk-body">{population.summary}</p>
          <PopulationPyramid population={population} />
          <PopulationTable population={population} />
          <p className="govuk-body-s govuk-!-margin-bottom-8">
            Source: {population.source} {population.year}
          </p>
        </div>
      ) : (
        <p className="govuk-body">Population by age and sex is not available for {name}.</p>
      )}
      {neighbours === undefined ? (
        <SectionError label="Statistical neighbours" />
      ) : neighbours.length > 0 ? (
        <>
          <h2 className="govuk-heading-l">Statistical neighbours for {name}</h2>
          <p className="govuk-body">
            {neighbours.length === 1
              ? `The upper-tier local authority most similar to ${name}.`
              : `The ${neighbours.length} upper-tier local authorities most similar to ${name}, most similar first.`}
          </p>
          <ol className="govuk-list govuk-list--number fphd-neighbour-list">
            {neighbours.map((neighbour) => (
              <li key={neighbour.code}>
                <Link className="govuk-link" to={geographyHref(neighbour.code)}>
                  {neighbour.name}
                </Link>
              </li>
            ))}
          </ol>
          <p className="govuk-body-s">Source: NHS England, peer groups 2024</p>
        </>
      ) : null}
    </>
  );
}
