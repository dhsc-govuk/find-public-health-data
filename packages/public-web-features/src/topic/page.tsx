import { GridColumn, GridRow, Markdown, Tabs } from '@fphd/ui';
import { Link, useLocation } from 'react-router';
import { type BrowseScope, scopePath, scopeTitleInSentence } from '../browse-scope.ts';
import { DataSection, useDataReady } from '../data-section.tsx';
import { SearchFilterPane } from '../search/filter-pane.tsx';
import { topicDisplayParams } from './filters.ts';
import { TopicGeographies } from './geographies.tsx';
import { TopicListing } from './listing.tsx';
import type { loadTopicPage } from './loader.ts';
import { TopicMoreInformation } from './more-information.tsx';
import { TopicKeywordSearch, TopicTableColumns } from './options.tsx';
import { TopicOverview } from './overview.tsx';
import { TopicSubtopicFilter } from './subtopic-filter.tsx';

type TopicData = Awaited<ReturnType<typeof loadTopicPage>>;

export function TopicPage(data: TopicData & { scope?: BrowseScope }) {
  const { topic, pageContent, content, overview, areas, scope = 'topic' } = data;
  const contentReady = useDataReady([overview, content, areas]);
  const location = useLocation();
  const path = `${scopePath(scope)}/${topic.slug}`;
  const displayParams = topicDisplayParams(new URLSearchParams(location.search));
  return (
    <div className="fphd-wide-layout fphd-topic-page">
      <nav aria-label="Breadcrumb" className="govuk-breadcrumbs">
        <ol className="govuk-breadcrumbs__list">
          <li className="govuk-breadcrumbs__list-item">
            <Link className="govuk-breadcrumbs__link" to="/">
              Home
            </Link>
          </li>
          <li className="govuk-breadcrumbs__list-item">
            <Link className="govuk-breadcrumbs__link" to={scopePath(scope)}>
              {scope === 'topic' ? 'Topics' : 'Frameworks and programmes'}
            </Link>
          </li>
        </ol>
      </nav>
      <h1 className="govuk-heading-xl">{topic.title}</h1>
      <Tabs
        contentReady={contentReady}
        sectionHeadings
        followNavigation
        history="push"
        paramKey="tab-topic"
        title={`${topic.title} contents`}
        items={[
          {
            id: 'topic-overview',
            param: 'overview',
            label: 'Overview',
            content: (
              <DataSection label="overview" resolve={overview}>
                {(overview) =>
                  overview ? (
                    <TopicOverview
                      overview={overview}
                      scope={scope}
                      summary={pageContent.summary}
                      topic={topic}
                    />
                  ) : pageContent.summary ? (
                    <Markdown html={pageContent.summary} />
                  ) : null
                }
              </DataSection>
            ),
          },
          {
            id: 'topic-data',
            param: 'data',
            label: 'Data',
            content: (
              <DataSection label="data" resolve={content}>
                {(content) =>
                  content ? (
                    <GridRow className="fphd-topic-data">
                      <GridColumn width="one-quarter">
                        <TopicKeywordSearch title={scopeTitleInSentence(scope, topic.title)} />
                        <TopicGeographies search={content.search} path={path} tab="data" />
                        <SearchFilterPane
                          action={path}
                          formAction={`${path}#topic-data`}
                          extraParams={{
                            ...displayParams,
                            'tab-topic': 'data',
                            sort: content.listing.sort,
                          }}
                          includeFrameworks={scope === 'topic'}
                          includeTopics={false}
                          includeDataPeriod
                          facets={content.search.facets}
                          state={content.search}
                          subtopicFilter={
                            scope === 'topic' && (
                              <TopicSubtopicFilter
                                path={path}
                                state={content.search}
                                subtopics={('subtopics' in topic ? topic.subtopics : []) ?? []}
                                sort={content.listing.sort}
                              />
                            )
                          }
                        />
                        <TopicTableColumns />
                      </GridColumn>
                      <GridColumn width="three-quarters">
                        <TopicListing data={{ topic, ...content }} scope={scope} />
                      </GridColumn>
                    </GridRow>
                  ) : null
                }
              </DataSection>
            ),
          },
          {
            id: 'topic-area-summaries',
            param: 'areas',
            label: 'Area summaries',
            content: (
              <DataSection label="area summaries" resolve={areas}>
                {(areas) =>
                  areas ? (
                    <GridRow>
                      <GridColumn width="one-quarter">
                        <TopicGeographies search={areas.search} path={path} tab="areas" />
                        <SearchFilterPane
                          action={path}
                          formAction={`${path}#topic-area-summaries`}
                          extraParams={{
                            ...displayParams,
                            'tab-topic': 'areas',
                            sort: areas.listing.sort,
                          }}
                          includeFrameworks={scope === 'topic'}
                          includeTopics={false}
                          compact
                          facets={areas.search.facets}
                          state={areas.search}
                          subtopicFilter={
                            scope === 'topic' && (
                              <TopicSubtopicFilter
                                path={path}
                                state={areas.search}
                                subtopics={('subtopics' in topic ? topic.subtopics : []) ?? []}
                                sort={areas.listing.sort}
                                tab="areas"
                              />
                            )
                          }
                        />
                      </GridColumn>
                      <GridColumn width="three-quarters">
                        <TopicListing data={{ topic, ...areas }} areas scope={scope} />
                      </GridColumn>
                    </GridRow>
                  ) : null
                }
              </DataSection>
            ),
          },
          {
            id: 'topic-publications',
            param: 'publications',
            label: 'More information',
            content: <TopicMoreInformation content={pageContent} topic={topic} />,
          },
        ]}
      />
    </div>
  );
}
