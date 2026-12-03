import { isOneOf } from '@fphd/utils/is-one-of';
import {
  alignedTrendSeries,
  availableConfidenceLevels,
  type BenchmarkJudgement,
  benchmarkJudgement,
  type ConfidenceLevel,
  dimensionValues,
  filterObservations,
  inequalityBreakdown,
  inequalityCategories,
  inequalityPeriods,
  sameSegment,
} from './data.ts';
import type { IndicatorObservation, SelectedIndicator } from './loader.ts';
import { sexObservations } from './no-england.ts';

export type InequalityRow = IndicatorObservation & { comparison: BenchmarkJudgement };

export function inequalityTableModel(indicator: SelectedIndicator, params: URLSearchParams) {
  const { areaData, detail } = indicator;
  const id = detail.shortId;
  const requestedSex = params.get(`sex-${id}`) ?? '';
  const sexes = dimensionValues(sexObservations(areaData), 'Sex');
  const sex = sexes.includes(requestedSex) ? requestedSex : '';
  // The category helpers infer a baseline, so they must only see the requested sex.
  const observationsForSex = (observations: IndicatorObservation[]) =>
    filterObservations(observations, { sex });
  const published = areaData.filter(
    ({ observations }) => inequalityCategories(observationsForSex(observations)).length > 0,
  );
  // England is left out when the indicator has no England value, and with a sex selected so is
  // any area with no data for it.
  const areas = published.length
    ? published
    : areaData.filter(({ areaCode, observations }) => {
        const needsData = areaCode === 'E92000001' || sex !== '';
        return !needsData || observationsForSex(observations).length > 0;
      });
  const area =
    areas.find(({ areaCode }) => areaCode === params.get(`ig-${id}`)) ??
    areas.find(({ areaCode }) => areaCode === 'E92000001') ??
    areas[0];
  // The tab's own sex choice offers only the sexes this area has breakdowns for. These come from
  // the breakdowns themselves, not the headline series: an indicator such as 90632 publishes
  // Male and Female only within its breakdowns, so the Indicator tab offers no sex for it.
  // The chosen sex stays on offer even without breakdowns, so the choice can be seen and undone.
  // A single sex is no choice, as on the Indicator tab, unless it is the one chosen.
  const sexesWithBreakdowns = sexes.filter(
    (value) =>
      value === sex ||
      inequalityCategories(filterObservations(area?.observations ?? [], { sex: value })).length > 0,
  );
  const sexOptions = sexesWithBreakdowns.length > 1 || sex ? sexesWithBreakdowns : [];
  const observations = observationsForSex(area?.observations ?? []);
  const categories = inequalityCategories(observations);
  const requestedCategory = params.get(`ic-${id}`) ?? '';
  const category = categories.includes(requestedCategory)
    ? requestedCategory
    : (categories[0] ?? '');
  const periods = inequalityPeriods(observations, category, detail.yearType);
  const requestedPeriod = params.get(`ip-${id}`) ?? '';
  const period = periods.some(({ value }) => value === requestedPeriod)
    ? requestedPeriod
    : (periods.at(-1)?.value ?? '');
  const rows = inequalityBreakdown(observations, category, period);
  const confidenceLevels = availableConfidenceLevels(rows);
  const requestedConfidence = params.get(`ci-${id}`);
  const confidence: ConfidenceLevel = isOneOf(confidenceLevels, requestedConfidence)
    ? requestedConfidence
    : 'none';
  const defaultConfidence: ConfidenceLevel = confidenceLevels.includes('99.8')
    ? '99.8'
    : confidenceLevels.includes('95')
      ? '95'
      : 'none';
  const comparisonConfidence: ConfidenceLevel = params.has(`ci-${id}`)
    ? confidence
    : defaultConfidence;
  // Hiding the intervals changes what is displayed, not how rows compare with England.
  const judgementConfidence =
    comparisonConfidence === 'none' ? defaultConfidence : comparisonConfidence;
  const first = rows[0];
  const reference = first
    ? {
        ...first,
        dimensions: first.dimensions.filter(
          ({ dimensionClass }) => dimensionClass !== 'inequality',
        ),
      }
    : undefined;
  const england = observationsForSex(
    areaData.find(({ areaCode }) => areaCode === 'E92000001')?.observations ?? [],
  );
  const benchmark = reference
    ? alignedTrendSeries(england, reference).find(
        (row) =>
          sameSegment(row, reference) &&
          row.fromDate === reference.fromDate &&
          row.toDate === reference.toDate,
      )
    : undefined;
  return {
    sex,
    sexes: sexOptions,
    areas,
    area,
    categories,
    category,
    periods,
    period,
    rows: rows.map(
      (row): InequalityRow => ({
        ...row,
        comparison: benchmarkJudgement(
          row,
          benchmark?.value ?? null,
          detail,
          judgementConfidence === '99.8' ? '99.8' : '95',
        ),
      }),
    ),
    confidenceLevels,
    confidence,
    comparisonConfidence,
    benchmark,
  };
}
