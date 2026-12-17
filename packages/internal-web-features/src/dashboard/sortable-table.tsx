import type { IndicatorSort, IndicatorSortColumn } from '@fphd/internal-api-features/contract';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

interface SortableTableProps<K extends string> {
  /** What the table lists, which its label starts with. */
  name: string;
  /** How the rows are ordered when no column sorts them, such as "oldest submission first". */
  ownOrder: string;
  headings: Record<K, string>;
  keys: K[];
  /** The sort each column's heading asks for; a column left out cannot be sorted. */
  sortColumns: Partial<Record<NoInfer<K>, IndicatorSortColumn>>;
  rows: { id: string; cells: Record<K, ReactNode> }[];
  /** The sort the table is in; undefined while it is in its own order. */
  sort: IndicatorSort | undefined;
  /** The address that shows the table in the given sort. */
  sortHref: (sort: IndicatorSort) => string;
}

type AriaSort = 'ascending' | 'descending' | 'none';

/**
 * A GOV.UK table whose sortable column headings are links that sort the table by that column:
 * ascending first, then descending when the table is already sorted ascending by it. The links
 * work without JavaScript, because the server sorts the rows. Each sortable heading carries
 * `aria-sort`, which tells assistive technology how the table is sorted, and the table's label
 * says it too. The first column is a row header, as in NotGovUK's table.
 */
export function SortableTable<K extends string>({
  name,
  ownOrder,
  headings,
  keys,
  sortColumns,
  rows,
  sort,
  sortHref,
}: SortableTableProps<K>) {
  const sortedKey = keys.find((key) => sort !== undefined && sortColumns[key] === sort.column);
  const label =
    sort === undefined || sortedKey === undefined
      ? `${name}, ${ownOrder}`
      : `${name}, sorted by ${headings[sortedKey].toLowerCase()}, ${sort.descending ? 'descending' : 'ascending'}`;

  function heading(key: K) {
    const column = sortColumns[key];
    if (column === undefined) {
      return (
        <th className="govuk-table__header" key={key} scope="col">
          {headings[key]}
        </th>
      );
    }
    const sortedAscending = key === sortedKey && sort?.descending === false;
    const ariaSort: AriaSort =
      key !== sortedKey ? 'none' : sortedAscending ? 'ascending' : 'descending';
    return (
      <th aria-sort={ariaSort} className="govuk-table__header" key={key} scope="col">
        <Link
          className="fphd-sort-link"
          preventScrollReset
          to={sortHref({ column, descending: sortedAscending })}
        >
          {headings[key]}
          <span aria-hidden="true" className="fphd-sort-link__arrows" />
        </Link>
      </th>
    );
  }

  return (
    <table aria-label={label} className="govuk-table">
      <thead className="govuk-table__head">
        <tr className="govuk-table__row">{keys.map(heading)}</tr>
      </thead>
      <tbody className="govuk-table__body">
        {rows.map(({ id, cells }) => (
          <tr className="govuk-table__row" key={id}>
            {keys.map((key, index) =>
              index === 0 ? (
                <th className="govuk-table__header" key={key} scope="row">
                  {cells[key]}
                </th>
              ) : (
                <td className="govuk-table__cell" key={key}>
                  {cells[key]}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
