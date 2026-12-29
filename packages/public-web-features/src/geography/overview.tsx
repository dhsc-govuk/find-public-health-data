import type { Population } from './population-model.ts';
import { PopulationPyramid } from './population-pyramid.tsx';
import { PopulationTable } from './population-table.tsx';

export function Overview({ name, population }: { name: string; population: Population | null }) {
  return (
    <>
      <h2 className="govuk-heading-l">Demographic information for {name}</h2>
      <h3 className="govuk-heading-m" id="geo-population-pyramid-heading">
        {population?.title ?? 'Population'} by age and sex
      </h3>
      {population ? (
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
    </>
  );
}
