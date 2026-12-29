import { MAX_AREA_NAME_LENGTH } from '@fphd/public-api-features/contract';
import {
  A,
  Button,
  DocumentTitle,
  ErrorSummary,
  GridColumn,
  GridRow,
  Hint,
  Input,
  Label,
  SectionBreak,
  UntilHydrated,
} from '@fphd/ui';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { SectionError } from '../data-section.tsx';
import { displayLimit, england } from './find-groups.ts';
import type { FindGeographyData } from './find-loader.ts';
import { FIND_GEOGRAPHY_PATH, geographyHref } from './links.ts';

type PageProps = FindGeographyData & {
  matches: FindGeographyData | undefined;
  load: (href: string) => void;
  cancel: () => void;
};

function Browse({ query, groups, matches, load, cancel }: PageProps) {
  const [value, setValue] = useState(query);
  const term = value.trim();
  const expanded = useRef(new Set<string>());
  const tree = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (term === query) {
      cancel();
      return;
    }
    const timer = setTimeout(
      () => load(`${FIND_GEOGRAPHY_PATH}?q=${encodeURIComponent(term)}&live=1`),
      300,
    );
    return () => clearTimeout(timer);
  }, [term, query, load, cancel]);
  const [previous, setPrevious] = useState<FindGeographyData>();
  useEffect(() => {
    if (matches?.groups || !matches) setPrevious(matches);
  }, [matches]);
  const current = term !== query && matches?.query === term ? matches : undefined;
  const filtered = current?.groups
    ? current
    : term !== query && previous
      ? previous
      : { query, groups };
  const failed = current ? current.groups === null : filtered.groups === null;
  const total = filtered.groups?.reduce((sum, group) => sum + group.total, 0) ?? 0;
  useEffect(() => {
    if (tree.current && filtered.query) tree.current.scrollTop = 0;
  }, [filtered.query]);
  return (
    <>
      <h2 className="govuk-heading-m">Browse geographies</h2>
      <p className="govuk-body">
        Browse integrated care boards (ICBs), upper-tier and lower-tier local authorities, middle
        layer super output areas (MSOAs), NHS regions and statistical regions, or search by name.
      </p>
      <form action={FIND_GEOGRAPHY_PATH} method="get">
        <div className="govuk-form-group govuk-!-margin-bottom-2">
          <Label classModifiers="s" htmlFor="geography-search">
            Search for a geography
          </Label>
          <Hint className="govuk-body-s govuk-!-margin-bottom-1" id="geography-hint">
            Search by area name
          </Hint>
          <Input
            aria-describedby="geography-hint"
            autoComplete="off"
            className="fphd-geo-search"
            id="geography-search"
            name="q"
            maxLength={MAX_AREA_NAME_LENGTH}
            type="search"
            value={value}
            onChange={(event) => setValue(event.currentTarget.value)}
          />
        </div>
        <UntilHydrated>
          <Button classModifiers="secondary" type="submit">
            Find geographies
          </Button>
        </UntilHydrated>
      </form>
      <p className="govuk-body govuk-!-margin-top-4 govuk-!-margin-bottom-2">
        <A href={geographyHref(england.code)}>{england.name}</A>
      </p>
      <p className="govuk-visually-hidden" aria-live="polite">
        {!failed && filtered.query && filtered.groups
          ? total === 0
            ? 'No geographies match'
            : total === 1
              ? '1 geography found'
              : `${total} geographies found`
          : ''}
      </p>
      {failed ? (
        <SectionError
          label="Geographies"
          href={current ? `${FIND_GEOGRAPHY_PATH}?q=${encodeURIComponent(term)}` : undefined}
        />
      ) : null}
      <fieldset className="fphd-geo-alt__tree" ref={tree} aria-label="Geographies grouped by level">
        {!failed && filtered.groups?.length === 0 ? (
          <p className="govuk-body-s">No geographies match your search.</p>
        ) : null}
        {filtered.groups?.map(({ name, areas, total }) => (
          <details
            className="fphd-geo-alt__group--single"
            key={`${filtered.query}:${name}`}
            open={Boolean(filtered.query) || expanded.current.has(name)}
            onToggle={(event) => {
              if (filtered.query) return;
              if (event.currentTarget.open) expanded.current.add(name);
              else expanded.current.delete(name);
            }}
          >
            <summary className="fphd-geo-alt__toggle">
              <span className="fphd-geo-alt__chevron" aria-hidden="true" />
              <span className="fphd-geo-alt__toggle-label">{name}</span>
            </summary>
            <div className="fphd-geo-alt__children">
              <ul className="govuk-list govuk-list--bullet">
                {areas.map((area) => (
                  <li key={area.code}>
                    <A href={geographyHref(area.code, name)}>{area.name}</A>
                  </li>
                ))}
              </ul>
              {total > displayLimit ? (
                <p className="govuk-body-s fphd-geo-alt__more">
                  Showing the first {displayLimit} of {total}. Search to narrow the list.
                </p>
              ) : null}
            </div>
          </details>
        ))}
      </fieldset>
    </>
  );
}

// The ONS licence wants the year of the ONS Postcode Directory release we load.
const POSTCODE_DATA_YEAR = 2026;

function Postcode({ result }: Pick<FindGeographyData, 'result'>) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (result) heading.current?.focus();
  }, [result]);
  const error = result?.error;
  return (
    <>
      <h2 className="govuk-heading-m">Search by postcode</h2>
      <p className="govuk-body">
        Enter a postcode to see the geographies it falls within, at every level this service covers.
      </p>
      <form action={FIND_GEOGRAPHY_PATH} method="get">
        <div className={error ? 'govuk-form-group govuk-form-group--error' : 'govuk-form-group'}>
          <Label classModifiers="s" htmlFor="postcode-input">
            Postcode
          </Label>
          <Hint id="postcode-hint">For example, TR11 3PX or RH11 7DH</Hint>
          {error ? (
            <p className="govuk-error-message" id="postcode-error">
              <span className="govuk-visually-hidden">Error:</span> {error}
            </p>
          ) : null}
          <Input
            id="postcode-input"
            name="postcode"
            type="text"
            defaultValue={result?.postcode ?? ''}
            autoComplete="postal-code"
            aria-describedby={error ? 'postcode-hint postcode-error' : 'postcode-hint'}
            className={error ? 'govuk-input--width-10 govuk-input--error' : 'govuk-input--width-10'}
          />
        </div>
        <Button type="submit">Search</Button>
      </form>
      {result?.failed ? (
        <SectionError label="Postcode results" />
      ) : result && !error ? (
        <>
          <h2 ref={heading} tabIndex={-1} className="govuk-heading-m">
            {result.rows ? 'Geographies available for' : 'We could not find any areas for'}{' '}
            {result.postcode}
          </h2>
          {result.rows ? (
            <>
              <p className="govuk-body">Select a geography to view its data.</p>
              <table className="govuk-table">
                <thead className="govuk-table__head">
                  <tr className="govuk-table__row">
                    <th scope="col" className="govuk-table__header">
                      Geography type
                    </th>
                    <th scope="col" className="govuk-table__header">
                      Area
                    </th>
                  </tr>
                </thead>
                <tbody className="govuk-table__body">
                  {result.rows.map((row) => (
                    <tr key={`${row.group}-${row.code}`} className="govuk-table__row">
                      <td className="govuk-table__cell">{row.label}</td>
                      <td className="govuk-table__cell">
                        <A href={geographyHref(row.code, row.group)}>{row.name}</A>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="govuk-body-s">
                Source: Office for National Statistics licensed under the{' '}
                <A href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">
                  Open Government Licence v3.0
                </A>
                . Contains OS data © Crown copyright and database right {POSTCODE_DATA_YEAR}.
                Contains Royal Mail data © Royal Mail copyright and database right{' '}
                {POSTCODE_DATA_YEAR}.
              </p>
            </>
          ) : (
            <p className="govuk-body">
              Check the postcode and try again. This service only covers postcodes in England.
            </p>
          )}
        </>
      ) : null}
    </>
  );
}

const title = 'Find data for a geography';

export function FindGeographyPage(props: PageProps) {
  const error = props.result?.error;
  return (
    <>
      <DocumentTitle pageTitle={title} hasErrors={Boolean(error)} />
      <nav aria-label="Breadcrumb" className="govuk-breadcrumbs">
        <ol className="govuk-breadcrumbs__list">
          <li className="govuk-breadcrumbs__list-item">
            <Link className="govuk-breadcrumbs__link" to="/">
              Home
            </Link>
          </li>
        </ol>
      </nav>
      <GridRow>
        <GridColumn width="two-thirds">
          {error ? <ErrorSummary errors={[{ name: 'postcode', message: error }]} /> : null}
          <h1 className="govuk-heading-xl">{title}</h1>
          <p className="govuk-body">
            Find indicators with data for an area. Search by postcode or browse areas by type.
          </p>
        </GridColumn>
      </GridRow>
      <GridRow>
        <GridColumn width="one-half">
          <SectionBreak size="l" visible />
          <Browse key={props.query} {...props} />
        </GridColumn>
        <GridColumn width="one-half">
          <SectionBreak size="l" visible />
          <Postcode result={props.result} />
        </GridColumn>
      </GridRow>
    </>
  );
}
