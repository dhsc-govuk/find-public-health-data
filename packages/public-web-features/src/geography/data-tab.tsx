import { GridColumn, GridRow } from '@fphd/ui';
import { useMemo } from 'react';
import { useLocation, useNavigation } from 'react-router';
import { SearchFilterPane } from '../search/filter-pane.tsx';
import { narrowsTopicIndicators, topicDisplayParams, topicSort } from '../topic/filters.ts';
import { TopicListing } from '../topic/listing.tsx';
import { TopicKeywordSearch, TopicTableColumns } from '../topic/options.tsx';
import type { GeographyPageData } from './detail-loader.ts';

export function DataTab({
  area,
  data,
}: {
  area: GeographyPageData['area'];
  data: Awaited<GeographyPageData['content']>;
}) {
  const { pathname, search } = useLocation();
  const pending = useNavigation().location;
  const params = new URLSearchParams(pending?.pathname === pathname ? pending.search : search);
  const q = params.get('q') ?? '';
  const state = useMemo(() => ({ ...data.search, q }), [data.search, q]);
  if (!data.total && !narrowsTopicIndicators(data.search))
    return <p className="govuk-body">There are no indicators with data for {area.name}.</p>;
  return (
    <GridRow className="fphd-topic-data">
      <GridColumn width="one-quarter">
        <TopicKeywordSearch title={area.name} geography />
        <SearchFilterPane
          action={pathname}
          formAction={`${pathname}#geography-data`}
          extraParams={{
            ...topicDisplayParams(params),
            ...(params.get('tier') === 'lower' ? { tier: 'lower' } : {}),
            'tab-geography': 'data',
            sort: topicSort(params.get('sort'), 'geography') ?? data.sort,
          }}
          includeTopics
          includeDataPeriod
          facets={data.search.facets}
          state={state}
        />
        <TopicTableColumns areaCode={area.code} />
      </GridColumn>
      <GridColumn width="three-quarters">
        <TopicListing data={{ area, ...data }} />
      </GridColumn>
    </GridRow>
  );
}
