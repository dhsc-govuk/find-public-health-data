import { GridColumn, GridRow, Markdown, type MarkdownHtml, SummaryList, Tag } from '@fphd/ui';
import { indicatorPath } from '@fphd/utils/indicator-path';
import { Link } from 'react-router';
import { type BrowseScope, scopePath, scopeTitleInSentence } from '../browse-scope.ts';
import { Sparkline } from '../indicator/charts/sparkline.tsx';
import { formatCalculatedValue, unitParts } from '../indicator/data.ts';
import { TrendTag } from '../indicator/trend-tag.tsx';
import { useChoices } from '../search/choices.ts';
import { EMPTY_SEARCH_STATE, searchUrl } from '../search/url.ts';
import { TopicGeographies } from './geographies.tsx';
import type { loadTopicPage } from './loader.ts';

type TopicData = Awaited<ReturnType<typeof loadTopicPage>>;
type Overview = NonNullable<Awaited<TopicData['overview']>>;

/** A highlight's value with its unit's signs, and the unit's words beside it in grey. */
function HighlightValue({ unit, value }: { unit: string | null; value: number }) {
  const { before, after, words } = unitParts(unit);
  return (
    <>
      {before}
      {formatCalculatedValue(value)}
      {after}
      {words ? (
        <>
          {' '}
          <span className="govuk-hint">{words}</span>
        </>
      ) : null}
    </>
  );
}

export function TopicOverview({
  topic,
  summary,
  overview,
  scope = 'topic',
}: {
  topic: TopicData['topic'];
  /** The topic's overview summary, which introduces the tab. */
  summary: MarkdownHtml | null;
  overview: Overview;
  scope?: BrowseScope;
}) {
  const { search, trends, area, unavailableArea, highlights } = overview;
  const { choices } = useChoices(search);
  const geographies = (
    <GridColumn width="one-quarter">
      <TopicGeographies search={search} path={`${scopePath(scope)}/${topic.slug}`} tab="overview" />
    </GridColumn>
  );
  // A topic added in the admin has no overview summary until it is given one.
  const intro = summary === null ? null : <Markdown html={summary} />;
  // An area with no data for any of the topic's indicators has no figures to show.
  if (unavailableArea)
    return (
      <GridRow className="fphd-topic-overview">
        {geographies}
        <GridColumn width="three-quarters">
          {intro}
          <h2 className="govuk-heading-m">
            {topic.title} has 0 indicators in {unavailableArea}
          </h2>
        </GridColumn>
      </GridRow>
    );
  return (
    <GridRow className="fphd-topic-overview">
      {geographies}
      <GridColumn width="three-quarters">
        {intro}
        <h2 className="govuk-heading-m">
          {topic.title} has {trends.total} {trends.total === 1 ? 'indicator' : 'indicators'}{' '}
          {area ? `in ${area.name}` : 'in total'}
        </h2>
        <p className="govuk-body">
          In {area?.name ?? 'England'}, the trend over the last 5 data points is:
        </p>
        <GridRow className="fphd-topic-trend-counts">
          <GridColumn width="one-half">
            <ul className="govuk-list">
              <li>
                <Tag className="fphd-trend-tag" classModifiers="green">
                  {trends.better} {trends.better === 1 ? 'is' : 'are'} getting better
                </Tag>
              </li>
              <li>
                <Tag className="fphd-trend-tag" classModifiers="red">
                  {trends.worse} {trends.worse === 1 ? 'is' : 'are'} getting worse
                </Tag>
              </li>
              <li>
                <Tag className="fphd-trend-tag" classModifiers="yellow">
                  {trends.unchanged} {trends.unchanged === 1 ? 'shows' : 'show'} no significant
                  change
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
        <p className="govuk-body">
          <Link
            className="govuk-link"
            to={searchUrl(
              { ...EMPTY_SEARCH_STATE, gaCodes: choices.gaCodes.slice(0, 1) },
              `${scopePath(scope)}/${topic.slug}`,
              { 'tab-topic': 'data' },
            )}
          >
            View all {scopeTitleInSentence(scope, topic.title)} indicators
          </Link>
        </p>
        {highlights.length > 0 && (
          <>
            <h2 className="govuk-heading-l">Highlighted indicators</h2>
            <div className="fphd-topic-highlight-grid">
              {highlights.map((highlight) => (
                <article className="fphd-topic-highlight" key={highlight.shortId}>
                  <h3 className="govuk-heading-s govuk-!-margin-bottom-3">
                    <Link className="govuk-link" to={indicatorPath(highlight.slug)}>
                      {highlight.name}
                    </Link>
                    {area ? (
                      <span className="govuk-hint fphd-topic-highlight__area">in {area.name}</span>
                    ) : null}
                  </h3>
                  {highlight.hasTrend ? (
                    <Sparkline
                      id={`topic-highlight-chart-${highlight.shortId}`}
                      title={`${highlight.name}, ${highlight.areaName}: trend chart`}
                      indicator={highlight}
                      areaName={highlight.areaName}
                      points={highlight.points}
                    />
                  ) : (
                    <p className="govuk-hint fphd-topic-highlight__no-trend">
                      No trend available
                      <br />
                      (not enough data)
                    </p>
                  )}
                  <SummaryList
                    items={[
                      { name: 'Most recent period', children: highlight.period },
                      {
                        name: 'Count',
                        children: highlight.count?.toLocaleString('en-GB') ?? 'No data',
                      },
                      {
                        name: 'Calculated value',
                        children:
                          highlight.value == null ? (
                            'No data'
                          ) : (
                            <HighlightValue unit={highlight.unit} value={highlight.value} />
                          ),
                      },
                      {
                        name: 'Trend (last 5 periods)',
                        children: <TrendTag trend={highlight.trend} />,
                      },
                    ]}
                  />
                </article>
              ))}
            </div>
          </>
        )}
      </GridColumn>
    </GridRow>
  );
}
