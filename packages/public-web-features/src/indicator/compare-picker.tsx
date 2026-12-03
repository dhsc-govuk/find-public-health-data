import { Autocomplete, Button, UntilHydrated } from '@fphd/ui';
import { useCallback } from 'react';
import { Form, Link, useLocation, useNavigate } from 'react-router';
import { DataSection } from '../data-section.tsx';
import { useIndicatorLinks } from './links.ts';
import type { IndicatorSummary } from './loader.ts';

export function ComparePicker({
  name,
  slug,
  compared,
  findSubject,
  findResults,
}: {
  name: string;
  slug: string;
  compared?: { name: string; slug: string } | undefined;
  findSubject: string;
  findResults: IndicatorSummary[] | Promise<IndicatorSummary[]>;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { indicatorSearch } = useIndicatorLinks();
  const urlFor = (shortId: string | null, hash = '') => {
    const params = new URLSearchParams(location.search);
    params.delete('find');
    if (shortId) params.set('compareWith', shortId);
    else params.delete('compareWith');
    params.set('tab-indicator', 'compare');
    return `${location.pathname}?${params}${hash}`;
  };
  const searchIndicators = useCallback(
    async (query: string, signal: AbortSignal) => {
      const response = await fetch(`${indicatorSearch}?q=${encodeURIComponent(query)}`, { signal });
      if (!response.ok) throw new Error(`Indicator search failed: ${response.status}`);
      const { indicators } = (await response.json()) as { indicators: IndicatorSummary[] };
      return indicators
        .filter((indicator) => indicator.slug !== slug)
        .map(({ name, shortId }) => ({ value: String(shortId), label: name }));
    },
    [slug, indicatorSearch],
  );

  return (
    <>
      <p className="govuk-body">
        Choose another indicator to compare with "{name}" in a scatter chart.
      </p>
      <Form
        className="fphd-compare-search"
        action={`${location.pathname}#indicator-compare-indicators`}
        method="get"
        preventScrollReset
      >
        {[...new URLSearchParams(location.search)]
          .filter(([key]) => key !== 'find' && key !== 'compareWith' && key !== 'tab-indicator')
          .map(([key, value], index) => (
            <input key={`${key}-${index}`} name={key} type="hidden" value={value} />
          ))}
        <input type="hidden" name="tab-indicator" value="compare" />
        <Autocomplete
          defaultValue={compared?.name ?? findSubject}
          label="Search for an indicator"
          name="find"
          source={searchIndicators}
          onSelect={(option) => {
            void navigate(urlFor(option.value), { preventScrollReset: true });
          }}
        />
        {compared ? (
          <Link
            className="govuk-link fphd-compare-search__clear"
            to={urlFor(null)}
            preventScrollReset
          >
            Clear search
          </Link>
        ) : null}
        <UntilHydrated>
          <Button type="submit">Search</Button>
        </UntilHydrated>
      </Form>
      {findSubject ? (
        <DataSection label="indicator search results" resolve={findResults}>
          {(results) => (
            <ul className="govuk-list">
              {results
                .filter((result) => result.slug !== slug)
                .map((result) => (
                  <li key={result.slug}>
                    <Link
                      className="govuk-link"
                      to={urlFor(String(result.shortId), '#indicator-compare-indicators')}
                      preventScrollReset
                    >
                      {result.name}
                    </Link>
                  </li>
                ))}
            </ul>
          )}
        </DataSection>
      ) : null}
    </>
  );
}
