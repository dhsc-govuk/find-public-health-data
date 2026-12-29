import { Button, Checkboxes, CollapsibleFilterCard, SearchField, UntilHydrated } from '@fphd/ui';
import { Form, Link, useLocation, useNavigate, useNavigation } from 'react-router';
import { TOPIC_AREA_COLUMNS, TOPIC_COLUMNS, topicColumns } from './data.ts';

export function TopicKeywordSearch({
  title,
  geography = false,
}: {
  title: string;
  geography?: boolean;
}) {
  const location = useLocation();
  const navigation = useNavigation();
  const params = new URLSearchParams(
    navigation.location?.pathname === location.pathname
      ? navigation.location.search
      : location.search,
  );
  const cleared = new URLSearchParams(params);
  if (geography) {
    params.set('tab-geography', 'data');
    cleared.set('tab-geography', 'data');
    cleared.delete('page');
  }
  cleared.delete('q');
  return (
    <Form
      method="get"
      action={`${location.pathname}#${geography ? 'geography-data' : 'topic-data'}`}
      preventScrollReset
      className="fphd-topic-keyword govuk-!-margin-bottom-6"
    >
      {[...params]
        .filter(([key]) => key !== 'q' && key !== 'page')
        .map(([name, value], index) => (
          <input key={`${name}-${index}`} type="hidden" name={name} value={value} />
        ))}
      <SearchField
        key={params.get('q') ?? ''}
        id="topic-keyword"
        name="q"
        labelSize="m"
        action={
          <Link
            className="govuk-link govuk-body-s govuk-!-margin-bottom-0"
            to={`${location.pathname}?${cleared}`}
            preventScrollReset
          >
            Clear search
          </Link>
        }
        label={
          geography ? `Search indicators for ${title}` : `Search ${title.toLowerCase()} indicators`
        }
        defaultValue={params.get('q') ?? ''}
      />
    </Form>
  );
}

export function TopicTableColumns() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigation();
  const params = new URLSearchParams(
    navigation.location?.pathname === location.pathname
      ? navigation.location.search
      : location.search,
  );
  const columns = topicColumns(params);
  const hasAreas =
    params.getAll('ga').some((code) => code && code !== 'E92000001') ||
    params.getAll('geo').some(Boolean);
  const offered = TOPIC_COLUMNS.filter(
    ({ value }) => hasAreas || !TOPIC_AREA_COLUMNS.includes(value),
  );
  return (
    <>
      <h2 className="govuk-heading-m">Display options</h2>
      <CollapsibleFilterCard active={false} headingLevel={3} title="Table columns">
        <Form method="get" action={`${location.pathname}#topic-data`} preventScrollReset>
          {[...params]
            .filter(([key]) => key !== 'columns-topic')
            .map(([name, value], index) => (
              <input key={`${name}-${index}`} type="hidden" name={name} value={value} />
            ))}
          <input type="hidden" name="columns-topic" value="none" />
          {!hasAreas
            ? columns
                .filter((value) => TOPIC_AREA_COLUMNS.includes(value))
                .map((value) => (
                  <input key={value} type="hidden" name="columns-topic" value={value} />
                ))
            : null}
          <Checkboxes
            id="topic-columns"
            name="columns-topic"
            classModifiers="small"
            label={<span className="govuk-visually-hidden">Table columns</span>}
            options={offered.map((option) => ({
              ...option,
              checked: columns.includes(option.value),
            }))}
            onChange={(event) => {
              const next = TOPIC_COLUMNS.map(({ value }) => value).filter((value) =>
                value === event.currentTarget.value
                  ? event.currentTarget.checked
                  : columns.includes(value),
              );
              params.set('columns-topic', next.join(',') || 'none');
              void navigate(
                { search: `?${params}` },
                { replace: true, preventScrollReset: true, flushSync: true },
              );
            }}
          />
          <UntilHydrated>
            <Button type="submit">Apply columns</Button>
          </UntilHydrated>
        </Form>
      </CollapsibleFilterCard>
    </>
  );
}
