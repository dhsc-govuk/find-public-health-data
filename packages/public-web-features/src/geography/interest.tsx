import type { IndicatorOfInterest, IndicatorsOfInterest } from '@fphd/public-api-features/contract';
import { CollapsibleFilterCard, TableScrollRegion } from '@fphd/ui';
import { indicatorPath } from '@fphd/utils/indicator-path';
import { expandedPeriodLabel } from '@fphd/utils/period-label';
import { Link } from 'react-router';
import { formatCalculatedValue, withUnit } from '../indicator/data.ts';
import { topicJudgement } from '../topic/data.ts';

type Side = 'best' | 'worst';

const DIRECTIONS = [
  { judgement: 'better', side: 'best' },
  { judgement: 'worse', side: 'worst' },
] as const;

const MIN_RANKED_AREAS = 10;

export function ordinal(place: number): string {
  const teen = place % 100 > 10 && place % 100 < 14;
  return `${place}${(teen ? undefined : ['', 'st', 'nd', 'rd'][place % 10]) || 'th'}`;
}

function inTenth({ rank }: IndicatorOfInterest, side: Side): boolean {
  return rank !== null && rank[side] <= rank.areas * 0.1;
}

function judgement(indicator: IndicatorOfInterest) {
  return topicJudgement(
    { ...indicator, lowerCi998: null, upperCi998: null },
    indicator.englandValue,
    indicator,
  );
}

function InterestTable({
  area,
  caption,
  indicators,
  side,
  persistent = false,
}: {
  area: { code: string; name: string };
  caption: string;
  indicators: IndicatorOfInterest[];
  side?: Side;
  persistent?: boolean;
}) {
  const value = (figure: number | null, unit: string | null) =>
    figure === null ? 'No data' : withUnit(formatCalculatedValue(figure), unit);
  return (
    <TableScrollRegion label={caption}>
      <table className="govuk-table govuk-!-margin-bottom-0 fphd-interest-table">
        <caption className="govuk-visually-hidden">{caption}</caption>
        <thead className="govuk-table__head">
          <tr className="govuk-table__row">
            <th className="govuk-table__header" scope="col">
              Indicator
            </th>
            <th className="govuk-table__header" scope="col">
              Period
            </th>
            <th className="govuk-table__header govuk-table__header--numeric" scope="col">
              {area.name}
            </th>
            <th className="govuk-table__header govuk-table__header--numeric" scope="col">
              England
            </th>
            {side ? (
              <th className="govuk-table__header govuk-table__header--numeric" scope="col">
                Rank <span className="govuk-!-font-weight-regular">(1st is {side})</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="govuk-table__body">
          {indicators.map((indicator) => (
            <tr
              className="govuk-table__row"
              key={`${indicator.shortId}|${indicator.sex}|${indicator.fromDate}|${indicator.toDate}`}
            >
              <th className="govuk-table__header govuk-!-font-weight-regular" scope="row">
                <Link
                  className="govuk-link"
                  to={`${indicatorPath(indicator.slug)}?as=${encodeURIComponent(area.code)}`}
                >
                  {indicator.name}
                  {indicator.sex ? ` (${indicator.sex})` : null}
                </Link>
                {persistent && indicator.persistentSince ? (
                  <span className="govuk-hint govuk-body-s govuk-!-display-block govuk-!-margin-bottom-0">
                    In the {side} 10% since{' '}
                    {expandedPeriodLabel(indicator.persistentSince, indicator.yearType)}
                  </span>
                ) : null}
              </th>
              <td className="govuk-table__cell">
                {expandedPeriodLabel(indicator, indicator.yearType)}
              </td>
              <td className="govuk-table__cell govuk-table__cell--numeric">
                {value(indicator.value, indicator.unit)}
              </td>
              <td className="govuk-table__cell govuk-table__cell--numeric">
                {value(indicator.englandValue, indicator.unit)}
              </td>
              {side && indicator.rank ? (
                <td className="govuk-table__cell govuk-table__cell--numeric">
                  {ordinal(indicator.rank[side])} of {indicator.rank.areas}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScrollRegion>
  );
}

/** The indicators where the area stands out from England, or from the other areas of its type. */
export function InterestSection({
  area,
  plural,
  interest,
}: {
  area: { code: string; name: string };
  /** The area's type in the plural, such as "upper-tier local authorities". */
  plural: string;
  interest: IndicatorsOfInterest;
}) {
  const ranked = interest.rankedAreas >= MIN_RANKED_AREAS;
  const unavailable =
    interest.rankedAreas === 0
      ? `Not available for ${plural}.`
      : `Not available, as there are too few ${plural} to rank.`;
  return (
    <>
      <h2 className="govuk-heading-l">Indicators of interest in {area.name}</h2>
      <p className="govuk-body">
        Indicators where {area.name} stands out from England, or from other {plural}. Only
        indicators where a higher or lower value is better are included.
      </p>
      {DIRECTIONS.map(({ judgement: verdict, side }) => {
        const standing = interest.indicators
          .filter((indicator) => inTenth(indicator, side))
          .sort((a, b) => (a.rank?.[side] ?? 0) - (b.rank?.[side] ?? 0));
        const cards = [
          {
            title: `Significantly ${verdict} than England`,
            indicators: interest.indicators.filter((indicator) => judgement(indicator) === verdict),
          },
          {
            title: `In the ${side} 10% of ${plural} in England`,
            indicators: standing,
            side,
          },
          {
            title: `Persistently in the ${side} 10% of ${plural} for the last 5 time points`,
            indicators: standing.filter(({ persistentSince }) => persistentSince !== null),
            side,
            persistent: true,
          },
        ];
        return (
          <div className="fphd-interest-group" key={verdict}>
            <h3 className="govuk-heading-m">
              Where {area.name} is doing {verdict}
            </h3>
            {cards.map(({ title, indicators, ...columns }) => {
              const total = new Set(indicators.map(({ shortId }) => shortId)).size;
              const missing = columns.side && !ranked;
              const count = missing
                ? 'Not available'
                : indicators.length === 0
                  ? 'No indicators'
                  : `${total} ${total === 1 ? 'indicator' : 'indicators'}`;
              return (
                <CollapsibleFilterCard
                  active={false}
                  headingLevel={4}
                  key={title}
                  note={count}
                  title={title}
                >
                  {missing || indicators.length === 0 ? (
                    <p className="govuk-body">{missing ? unavailable : 'No indicators.'}</p>
                  ) : (
                    <InterestTable
                      area={area}
                      caption={title}
                      indicators={indicators}
                      {...columns}
                    />
                  )}
                </CollapsibleFilterCard>
              );
            })}
          </div>
        );
      })}
    </>
  );
}
