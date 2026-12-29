import { Pagination, Select, UntilHydrated } from '@fphd/ui';
import { Form, useLocation } from 'react-router';
import { searchPageCount } from '../search/pagination.ts';
import { TOPIC_SORTS } from '../topic/data.ts';
import { TopicKeywordSearch } from '../topic/options.tsx';
import { TopicDataTable } from '../topic/tables/data-table.tsx';
import type { GeographyPageData } from './detail-loader.ts';

export function DataTab({
  area,
  data,
}: {
  area: GeographyPageData['area'];
  data: Awaited<GeographyPageData['content']>;
}) {
  const { pathname, search } = useLocation();
  const { total, page, limit, sort, query, table } = data;
  const pages = searchPageCount(total, limit);
  const params = new URLSearchParams({ 'tab-geography': 'data' });
  if (new URLSearchParams(search).get('tier') === 'lower') params.set('tier', 'lower');
  if (query) params.set('q', query);
  if (!total && !query)
    return <p className="govuk-body">There are no indicators with data for {area.name}.</p>;
  return (
    <div className="fphd-topic-data">
      <TopicKeywordSearch title={area.name} geography />
      <div className="fphd-results-sort govuk-!-margin-bottom-3">
        <h2 className="govuk-heading-m govuk-!-margin-bottom-0" aria-live="polite">
          {total.toLocaleString('en-GB')} {total === 1 ? 'indicator' : 'indicators'}
        </h2>
        <Form method="get" action={`${pathname}#geography-data`} className="fphd-sort-inline">
          {[...params].map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <Select
            id="geography-sort"
            label="Sort by"
            name="sort"
            options={TOPIC_SORTS.filter(({ value }) => value.startsWith('name-'))}
            value={sort}
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
          />
          <UntilHydrated>
            <button className="govuk-button govuk-button--secondary" type="submit">
              Sort indicators
            </button>
          </UntilHydrated>
        </Form>
      </div>
      {total ? (
        <TopicDataTable
          title={area.name}
          areaCode={area.code}
          model={table}
          columns={['period', 'trend', 'value', 'chart', 'summary']}
        />
      ) : (
        <p className="govuk-body">No indicators match your search terms.</p>
      )}
      {pages > 1 && (
        <Pagination
          currentPage={page}
          landmarkLabel="Indicator pages"
          links={Array.from({ length: pages }, (_, i) => ({
            href: `${pathname}?${params}&sort=${sort}&page=${i + 1}#geography-data`,
          }))}
        />
      )}
    </div>
  );
}
