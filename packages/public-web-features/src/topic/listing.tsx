import { FilterChip, FilterChips, InsetText, Select, UntilHydrated } from '@fphd/ui';
import { useId, useMemo } from 'react';
import { Form, Link, useLocation, useNavigation } from 'react-router';
import { type BrowseScope, scopeAllowsSort, scopePath } from '../browse-scope.ts';
import { DownloadShareData } from '../download-share.tsx';
import { geographyGroupLabel } from '../geography/groups.ts';
import { Showing, toShowing } from '../indicator/showing.tsx';
import { useChoices } from '../search/choices.ts';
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
  scope = 'topic',
}: {
  data: TopicData;
  areas?: boolean;
  scope?: BrowseScope;
}) {
  const { topic, search, listing } = data;
  const tableId = useId();
  const location = useLocation();
  const navigation = useNavigation();
  const path = `${scopePath(scope)}/${topic.slug}`;
  const tab = areas ? 'areas' : 'data';
  const { choices, params } = useChoices(search);
  // Area summaries keeps the type it shows when the address names none, unless an area still loading
  // may belong to another.
  const keepsType =
    areas &&
    !choices.geoLevels.length &&
    choices.gaCodes.every((code) => search.gaCodes.includes(code));
  const geoLevels = keepsType ? search.geoLevels : choices.geoLevels;
  params.set('tab-topic', tab);
  const columnKey = new URLSearchParams(
    [...params].filter(([key]) => key === 'columns-topic'),
  ).toString();
  const columns = useMemo(() => topicColumns(new URLSearchParams(columnKey)), [columnKey]);
  const sourceTable = useMemo(() => expandTopicTable(data.table), [data.table]);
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
  const trendArea = table.kind === 'data' && table.compared ? table.areas[0]?.name : undefined;
  const total = search.searchResult.total;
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
                  choices.gaCodes,
                  geoLevels.filter((entry) => entry !== level),
                )}
              >
                {level}
              </FilterChip>
            ),
          )}
          {search.gaCodes.map((code) => {
            const name = search.gaAreaNames[code] ?? code;
            return (
              <FilterChip
                key={code}
                value={code}
                removeLabel={name}
                onRemove={geographyUrl(
                  choices.gaCodes.filter((entry) => entry !== code),
                  geoLevels,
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
            to={geographyUrl([], areas ? geoLevels : [])}
          >
            Clear all
          </Link>
        ) : null}
      </Showing>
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
            allDataHref={`${path}/table.csv?${topicAllDataSearch()}`}
            downloadLabel="Download filtered data (CSV)"
            allDataLabel="Download all data (CSV)"
          />
        ) : null}
        <Form
          action={`${path}#${areas ? 'topic-area-summaries' : 'topic-data'}`}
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
                : (topicSort(params.get('sort'), scope) ?? listing.sort)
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
      {search.searchResult.page === undefined &&
      search.searchResult.total > search.searchResult.limit ? (
        <InsetText>
          Showing the first {search.searchResult.limit} indicators. Add filters to narrow the list.
        </InsetText>
      ) : null}
      {!areas && listing.sort.startsWith('trend-') ? (
        <p className="govuk-body-s">
          Trend sorting uses England's headline series. Indicators without a calculated trend
          {trendArea ? ` for ${trendArea}` : ''} appear last.
        </p>
      ) : null}
      {!hasRows ? (
        <InsetText>
          {areas && total === 0 && search.geoLevels[0] && !narrowsTopicIndicators(search)
            ? `No indicators in this ${scope} have data for ${geographyGroupLabel(search.geoLevels[0])}.`
            : 'No indicators match your selected filters or search terms.'}
        </InsetText>
      ) : table.kind === 'areas' ? (
        <>
          {data.data.areasLimited && !data.defaultAreas ? (
            <InsetText>
              Showing the first {data.data.selectedAreas.length} areas. Select fewer areas to change
              which ones are shown.
            </InsetText>
          ) : null}
          <div aria-busy={loading}>
            <AreaSummariesTable
              model={table}
              params={params}
              path={path}
              topicTitle={topic.title}
              geographyGroup={search.geoLevels[0]}
            />
          </div>
        </>
      ) : (
        <div aria-busy={loading}>
          <TopicDataTable id={tableId} model={table} title={topic.title} columns={columns} />
        </div>
      )}
    </>
  );
}
