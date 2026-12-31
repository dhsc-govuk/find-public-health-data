import type { TopicTrendSummary } from '@fphd/public-api-features/contract';
import { GridColumn, GridRow, Tag } from '@fphd/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function TrendCounts({
  trends,
  sortedHref,
}: {
  trends: TopicTrendSummary;
  /** Where the indicators are listed with those getting better, or worse, first. */
  sortedHref?: (sort: 'trend-better' | 'trend-worse') => string;
}) {
  const sorted = (direction: 'better' | 'worse', label: ReactNode) => {
    const tag = (
      <Tag className="fphd-trend-tag" classModifiers={direction === 'better' ? 'green' : 'red'}>
        {label}
      </Tag>
    );
    return sortedHref && trends[direction] > 0 ? (
      <Link className="govuk-link" to={sortedHref(`trend-${direction}`)}>
        {tag}
      </Link>
    ) : (
      tag
    );
  };
  return (
    <GridRow className="fphd-topic-trend-counts">
      <GridColumn width="one-half">
        <ul className="govuk-list">
          <li>
            {sorted(
              'better',
              <>
                {trends.better} {trends.better === 1 ? 'is' : 'are'} getting better
              </>,
            )}
          </li>
          <li>
            {sorted(
              'worse',
              <>
                {trends.worse} {trends.worse === 1 ? 'is' : 'are'} getting worse
              </>,
            )}
          </li>
          <li>
            <Tag className="fphd-trend-tag" classModifiers="yellow">
              {trends.unchanged} {trends.unchanged === 1 ? 'shows' : 'show'} no significant change
            </Tag>
          </li>
        </ul>
      </GridColumn>
      <GridColumn width="one-half">
        <ul className="govuk-list">
          <li>
            <Tag className="fphd-trend-tag" classModifiers="grey">
              {trends.increasing} {trends.increasing === 1 ? 'is' : 'are'} going up (higher is
              neither better nor worse)
            </Tag>
          </li>
          <li>
            <Tag className="fphd-trend-tag" classModifiers="grey">
              {trends.decreasing} {trends.decreasing === 1 ? 'is' : 'are'} going down (higher is
              neither better nor worse)
            </Tag>
          </li>
          <li>
            <Tag className="fphd-trend-tag" classModifiers="grey">
              {trends.unavailable} cannot have a trend calculated
            </Tag>
          </li>
        </ul>
      </GridColumn>
    </GridRow>
  );
}
