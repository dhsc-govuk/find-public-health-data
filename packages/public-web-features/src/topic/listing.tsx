import { FilterChip, FilterChips, InsetText, Pagination, Select, UntilHydrated } from '@fphd/ui';
import { useId, useMemo } from 'react';
import { Form, Link, useLocation, useNavigation } from 'react-router';
import { type BrowseScope, scopeAllowsSort, scopePath } from '../browse-scope.ts';
import { DownloadShareData } from '../download-share.tsx';
import type { GeographyPageData } from '../geography/detail-loader.ts';
import { geographyGroupLabel } from '../geography/groups.ts';
import { Showing, toShowing } from '../indicator/showing.tsx';
import { searchPageCount } from '../search/pagination.ts';
import { expandTopicTable } from './compact-table.ts';
import {
  AREA_SUMMARY_SORTS,
  DEFAULT_TOPIC_AREA_GROUP,
  TOPIC_SORTS,
  topicAllDataSearch,
  topicAreaRowSort,
  topicColumns,
} from './data.ts';
import {
  fixedGeographyParams,
  narrowsTopicIndicators,
  topicDataKey,
  topicGeographyParams,
  topicSort,
} from './filters.ts';
import type { loadTopicPage } from './loader.ts';
import { AreaSummariesTable } from './tables/area-summaries-table.tsx';
import { TopicDataTable } from './tables/data-table.tsx';

type TopicPageData = Awaited<ReturnType<typeof loadTopicPage>>;
type TopicData = { topic: TopicPageData['topic'] } & NonNullable<
  Awaited<TopicPageData['content'] | TopicPageData['areas']>
>;

export function TopicListing({
  data,
  areas = false,
  scope: requestedScope = 'topic',
}: {
  data: TopicData | (Awaited<GeographyPageData['content']> & { area: GeographyPageData['area'] });
  areas?: boolean;
  scope?: BrowseScope;
}) {
  const { search } = data;
  const geography = 'area' in data;
  const scope = geography ? 'geography' : requestedScope;
  const title = geography ? data.area.name : data.topic.title;
  const sort = geography ? data.sort : data.listing.sort;
  const result = geography ? data : data.search.searchResult;
  const pages = geography ? searchPageCount(data.total, data.limit) : 1;
  const tableId = useId();
  const location = useLocation();
  const navigation = useNavigation();
  const path = geography ? location.pathname : `${scopePath(requestedScope)}/${data.topic.slug}`;
  const tab = areas ? 'areas' : 'data';
  const params = new URLSearchParams(
    navigation.location?.pathname === location.pathname
      ? navigation.location.search
      : location.search,
  );
  if (geography) fixedGeographyParams(params);
  else params.set('tab-topic', tab);
  const allDataSearch = geography
    ? topicAllDataSearch(data.area.code, params.get('tier'))
    : topicAllDataSearch();
  const columnKey = new URLSearchParams(
    [...params].filter(([key]) => key === 'columns-topic'),
  ).toString();
  const columns = useMemo(() => topicColumns(new URLSearchParams(columnKey)), [columnKey]);
  const sourceTable = useMemo(
    () => (geography ? data.table : expandTopicTable(data.table)),
    [data.table, geography],
  );
  const areaKey = new URLSearchParams([...params].filter(([key]) => key === 'ga')).toString();
  const sameGroup = search.geoLevels.includes(
    params.get('geo') ?? search.geoLevels[0] ?? DEFAULT_TOPIC_AREA_GROUP,
  );
  const table = useMemo(() => {
    const selectedCodes = new URLSearchParams(areaKey).getAll('ga');
    if (
      sourceTable.kind !== 'areas' ||
      !sameGroup ||
      selectedCodes.length === 0 ||
      !selectedCodes.every((code) => sourceTable.areas.some(({ areaCode }) => areaCode === code))
    )
      return sourceTable;
    const selectedAreas = new Set(selectedCodes);
    return {
      ...sourceTable,
      areas: sourceTable.areas.filter(({ areaCode }) => selectedAreas.has(areaCode)),
      rows: sourceTable.rows.map((row) => ({
        ...row,
        cells: row.cells.filter(({ areaCode }) => selectedAreas.has(areaCode)),
      })),
    };
  }, [sourceTable, areaKey, sameGroup]);
  // Rows without a trend for the table's first area column go last, as the table model orders them.
  const trendArea =
    !geography && table.kind === 'data' && table.compared ? table.areas[0]?.name : undefined;
  const total = result.total;
  const hasRows = table.rows.length > 0;
  const sortParam = areas ? 'areaRowSort' : 'sort';
  const showingId = `topic-${tab}-showing`;
  // Area summaries always shows one type of geography, so only its chosen areas can be removed.
  const geographyUrl = (gaCodes: string[], geoLevels: string[]) =>
    toShowing(`${path}?${topicGeographyParams(params, tab, gaCodes, geoLevels)}`, showingId);
  const loading =
    data.dataKey !==
    topicDataKey(
      navigation.location?.pathname === location.pathname ? navigation.location : location,
      scope,
    );
  return (
    <>
      {!areas && hasRows ? (
        <a
          className="govuk-skip-link"
          href={`#${tableId}`}
          onClick={(event) => {
            event.preventDefault();
            event.currentTarget.ownerDocument.getElementById(tableId)?.focus();
          }}
        >
          Skip to indicators table
        </a>
      ) : null}
      {!geography && (
        <Showing id={showingId}>
          <FilterChips collapse>
            <FilterChip value="E92000001">England</FilterChip>
            {search.geoLevels.map((level) =>
              areas ? (
                <FilterChip key={level} value={level}>
                  All {geographyGroupLabel(level)}
                </FilterChip>
              ) : (
                <FilterChip
                  key={level}
                  value={level}
                  removeLabel={level}
                  onRemove={geographyUrl(
                    search.gaCodes,
                    search.geoLevels.filter((entry) => entry !== level),
                  )}
                >
                  {level}
                </FilterChip>
              ),
            )}
            {search.gaCodes.map((code) => {
              const name = data.search.gaAreaNames[code] ?? code;
              return (
                <FilterChip
                  key={code}
                  value={code}
                  removeLabel={name}
                  onRemove={geographyUrl(
                    search.gaCodes.filter((entry) => entry !== code),
                    search.geoLevels,
                  )}
                >
                  {name}
                </FilterChip>
              );
            })}
          </FilterChips>
          {search.gaCodes.length || (!areas && search.geoLevels.length) ? (
            <Link
              className="govuk-link govuk-body-s"
              preventScrollReset
              to={geographyUrl([], areas ? search.geoLevels : [])}
            >
              Clear all
            </Link>
          ) : null}
        </Showing>
      )}
      <div className="fphd-results-sort govuk-!-margin-bottom-3">
        <h2
          aria-atomic="true"
          aria-live="polite"
          className="govuk-heading-m govuk-!-margin-bottom-0"
        >
          {total.toLocaleString()} {total === 1 ? 'indicator' : 'indicators'}
          {loading ? (
            <span className="govuk-body-s govuk-!-margin-left-2" role="status">
              Updating results…
            </span>
          ) : null}
        </h2>
      </div>
      <div className="fphd-topic-sort-row">
        {hasRows ? (
          <DownloadShareData
            inline
            href={`${path}/table.csv?${params}`}
            allDataHref={`${path}/table.csv?${allDataSearch}`}
            downloadLabel="Download filtered data (CSV)"
            allDataLabel="Download all data (CSV)"
          />
        ) : null}
        <Form
          action={`${path}#${areas ? 'topic-area-summaries' : geography ? 'geography-data' : 'topic-data'}`}
          className="fphd-sort-inline"
          method="get"
          preventScrollReset
        >
          {[...params]
            .filter(([key]) => key !== sortParam && key !== 'page')
            .map(([name, value], index) => (
              <input key={`${name}-${index}`} name={name} type="hidden" value={value} />
            ))}
          <Select
            id={`topic-sort-${tab}`}
            label={areas ? 'Sort indicators by:' : 'Sort by'}
            name={sortParam}
            options={(areas ? [...AREA_SUMMARY_SORTS] : TOPIC_SORTS).filter(({ value }) =>
              scopeAllowsSort(scope, value),
            )}
            value={
              areas
                ? topicAreaRowSort(params, scope)
                : (topicSort(params.get('sort'), scope) ?? sort)
            }
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
          />
          <UntilHydrated>
            <button className="govuk-button govuk-button--secondary" type="submit">
              Sort indicators
            </button>
          </UntilHydrated>
        </Form>
      </div>
      {result.page === undefined && result.total > result.limit ? (
        <InsetText>
          Showing the first {result.limit} indicators. Add filters to narrow the list.
        </InsetText>
      ) : null}
      {!areas && sort.startsWith('trend-') ? (
        <p className="govuk-body-s">
          {geography
            ? `Trend sorting uses the trend for ${title}. Indicators without one appear last.`
            : `Trend sorting uses England's headline series. Indicators without a calculated trend${trendArea ? ` for ${trendArea}` : ''} appear last.`}
        </p>
      ) : null}
      {!hasRows ? (
        <InsetText>
          {areas && total === 0 && search.geoLevels[0] && !narrowsTopicIndicators(search)
            ? `No indicators in this ${scope} have data for ${geographyGroupLabel(search.geoLevels[0])}.`
            : 'No indicators match your selected filters or search terms.'}
        </InsetText>
      ) : table.kind === 'areas' ? (
        !geography && (
          <>
            {data.data.areasLimited && !data.defaultAreas ? (
              <InsetText>
                Showing the first {data.data.selectedAreas.length} areas. Select fewer areas to
                change which ones are shown.
              </InsetText>
            ) : null}
            <div aria-busy={loading}>
              <AreaSummariesTable
                model={table}
                params={params}
                path={path}
                topicTitle={title}
                geographyGroup={search.geoLevels[0]}
              />
            </div>
          </>
        )
      ) : (
        <div aria-busy={loading}>
          <TopicDataTable
            id={tableId}
            model={table}
            title={title}
            {...(geography ? { areaCode: data.area.code } : {})}
            columns={columns}
          />
        </div>
      )}
      {pages > 1 && (
        <Pagination
          currentPage={result.page ?? 1}
          landmarkLabel="Indicator pages"
          links={Array.from({ length: pages }, (_, i) => {
            const next = new URLSearchParams(params);
            next.set('page', String(i + 1));
            return { href: `${path}?${next}#geography-data` };
          })}
        />
      )}
    </>
  );
}
