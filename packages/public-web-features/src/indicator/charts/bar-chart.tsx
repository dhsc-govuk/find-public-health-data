import { ChartSection } from '@fphd/ui';
import { periodLabel } from '@fphd/utils/period-label';
import { type ConfidenceLevel, inequalityCategoryLabel, segmentLabel } from '../data.ts';
import type { InequalityRow } from '../inequalities.ts';
import type { IndicatorPageDetail } from '../loader.ts';
import { ChartSources } from './chart-elements.tsx';
import { ObservationBars } from './observation-bars.tsx';

export function InequalitiesChart({
  id,
  observations,
  indicator,
  confidence,
  benchmark,
  areaName,
  sex = '',
}: {
  id: string;
  observations: InequalityRow[];
  indicator: IndicatorPageDetail;
  confidence: ConfidenceLevel;
  benchmark: number | null;
  areaName: string;
  sex?: string;
}) {
  const first = observations[0];
  const dimension = first?.dimensions.find(({ dimensionClass }) => dimensionClass === 'inequality');
  const selection = `${areaName}${sex ? `, ${sex}` : ''}`;
  const title = `Inequalities: ${indicator.name}, ${selection}${
    first && dimension
      ? `, ${inequalityCategoryLabel(dimension.type)}, ${periodLabel(first, indicator.yearType)}`
      : ''
  }`;
  return (
    <ChartSection id={id} title={title}>
      <h2 className="govuk-heading-s govuk-!-margin-bottom-2">
        Chart of inequalities: {indicator.name}, {selection}
      </h2>
      <ObservationBars
        rows={observations.map((observation) => ({
          key: segmentLabel(observation),
          name:
            observation.dimensions.find(({ type }) => type === dimension?.type)?.value ??
            segmentLabel(observation),
          observation,
          comparison: observation.comparison,
        }))}
        confidence={confidence}
        indicator={indicator}
        title={title}
        group="Segment"
        {...(benchmark === null
          ? {}
          : { benchmark: { name: 'England average', value: benchmark } })}
      />
      {benchmark === null ? (
        <p className="govuk-body-s">No England benchmark is available for this selection.</p>
      ) : null}
      <ChartSources indicators={[indicator]} />
    </ChartSection>
  );
}
