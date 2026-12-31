import type { DataTableProblemCode } from '@fphd/internal-api-features/contract';
import type { ReactNode } from 'react';

import type { DataTableProblem } from './loader.ts';

/** One row of the problems table. */
export interface ProblemRow {
  problem: string;
  detail: ReactNode;
  actions: readonly string[];
}

const CHECK_FILE = 'check you uploaded the correct data table';
const FIX_FILE = 'fix the data table and re-upload it';
const FIX_ACTIONS = [CHECK_FILE, FIX_FILE];
/** The action the problems page links to the page for choosing the kind of update. */
export const CHANGE_UPDATE = 'change the type of data table update you want to make';
const REMOVE_EXISTING_ACTIONS = [
  CHECK_FILE,
  'remove the facts that are already in the indicator from your data table and re-upload the data table',
  CHANGE_UPDATE,
];

function unmatchedActions(what: string) {
  return [CHECK_FILE, `check the reference data ${what} you intended`, FIX_FILE];
}

/** "There is 1 row" or "There are 3 rows". */
function thereAre(count: number, singular: string, plural: string): string {
  return count === 1
    ? `There is 1 ${singular}`
    : `There are ${count.toLocaleString('en-GB')} ${plural}`;
}

function BulletList({ items }: { items: readonly string[] }) {
  return (
    <ul className="govuk-list govuk-list--bullet">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** A lead sentence and the examples, which say "including" when they are not all of them. */
function Examples({
  lead,
  problem,
  format = (item) => item,
}: {
  lead: string;
  problem: DataTableProblem;
  format?: (item: string) => string;
}) {
  const partial = problem.items.length < problem.count;

  return (
    <>
      <p className="govuk-body">{`${lead}${partial ? ', including' : ''}:`}</p>
      <BulletList items={problem.items.map(format)} />
    </>
  );
}

/** "1 fact in your data table already exists", or "3 facts in your data table already exist". */
function facts(count: number, singular: string, plural: string): string {
  return count === 1
    ? `1 fact in your data table ${singular}`
    : `${count.toLocaleString('en-GB')} facts in your data table ${plural}`;
}

const row = (item: string) => `row ${item}`;
const heading = (item: string) => (item === '' ? '(no heading)' : item);

interface Content {
  problem: string;
  detail: (problem: DataTableProblem) => ReactNode;
  actions: readonly string[];
}

function rowsContent(problem: string, what: string): Content {
  return {
    problem,
    detail: (found) => (
      <Examples
        lead={`${thereAre(found.count, 'row', 'rows')} in your data table ${what}`}
        problem={found}
        format={row}
      />
    ),
    actions: FIX_ACTIONS,
  };
}

function unmatchedContent(problem: string, singular: string, plural: string, what: string) {
  return {
    problem,
    detail: (found: DataTableProblem) => (
      <Examples
        lead={`${thereAre(found.count, `instance of ${singular}`, `instances of ${plural}`)} in your data table that could not be matched to the reference data`}
        problem={found}
      />
    ),
    actions: unmatchedActions(what),
  };
}

const CONTENT: Record<Exclude<DataTableProblemCode, 'missing_column'>, Content> = {
  unreadable: {
    problem: 'Data table could not be read',
    detail: () => (
      <p className="govuk-body">
        The data table could not be read as a CSV (comma-separated values) file.
      </p>
    ),
    actions: [CHECK_FILE, 'save the data table as a CSV file and re-upload it'],
  },
  unrecognised_columns: {
    problem: 'Columns not recognised',
    detail: (found) => (
      <Examples
        lead={`${thereAre(found.count, 'column', 'columns')} in your data table with a heading that is not recognised`}
        problem={found}
        format={heading}
      />
    ),
    actions: FIX_ACTIONS,
  },
  repeated_columns: {
    problem: 'Columns repeated',
    detail: (found) => (
      <Examples
        lead={`${thereAre(found.count, 'column heading', 'column headings')} used more than once in your data table`}
        problem={found}
      />
    ),
    actions: FIX_ACTIONS,
  },
  unpaired_category: {
    problem: 'category_type and category must be used together',
    detail: (found) =>
      found.items.length === 0 ? (
        <p className="govuk-body">
          Your data table has a category_type column without a category column, or a category column
          without a category_type column.
        </p>
      ) : (
        <Examples
          lead={`${thereAre(found.count, 'row', 'rows')} in your data table with a category_type and no category, or a category and no category_type`}
          problem={found}
          format={row}
        />
      ),
    actions: FIX_ACTIONS,
  },
  no_rows: {
    problem: 'Data table has no rows',
    detail: () => (
      <p className="govuk-body">Your data table has column headings but no rows of data.</p>
    ),
    actions: FIX_ACTIONS,
  },
  wrong_cell_count: rowsContent(
    'Rows with the wrong number of cells',
    'with more or fewer cells than there are columns',
  ),
  missing_cells: rowsContent(
    'Rows missing an area code or period',
    'without an area_code, period_start or period_end',
  ),
  unmatched_area_codes: unmatchedContent(
    'Area codes could not be matched to reference data',
    'an area code',
    'area codes',
    'codes',
  ),
  invalid_periods: rowsContent(
    'Periods could not be read',
    'where period_start or period_end is not a date written as YYYY-MM-DD, or period_end is before period_start',
  ),
  unmatched_sexes: unmatchedContent(
    'Sex values could not be matched to reference data',
    'a sex value',
    'sex values',
    'names',
  ),
  unmatched_ages: unmatchedContent(
    'Ages could not be matched to reference data',
    'an age',
    'ages',
    'names',
  ),
  unmatched_categories: unmatchedContent(
    'Categories could not be matched to reference data',
    'a category',
    'categories',
    'names',
  ),
  unmatched_value_notes: unmatchedContent(
    'Value notes could not be matched to reference data',
    'a value note',
    'value notes',
    'names',
  ),
  ambiguous_names: {
    problem: 'Names match more than one reference data record',
    detail: (found) => (
      <Examples
        lead={`${thereAre(found.count, 'instance of a name', 'instances of names')} in your data table that match more than one reference data record, which differ only in capital letters`}
        problem={found}
      />
    ),
    actions: [CHECK_FILE, 'ask the service team to correct the reference data'],
  },
  invalid_numbers: rowsContent(
    'Numbers could not be read',
    'with a number that could not be read, such as one with a thousands separator, a unit or words',
  ),
  duplicate_rows: rowsContent(
    'Rows repeated',
    'with the same area code, period, sex, age and category as an earlier row',
  ),
  unrecognised_change_types: {
    problem: 'Change types not recognised',
    detail: (found) => (
      <Examples
        lead={`${thereAre(found.count, 'row', 'rows')} in your data table with a change_type that is not ‘revised’ or ‘corrected’`}
        problem={found}
      />
    ),
    actions: FIX_ACTIONS,
  },
  existing_rows: {
    problem: 'Data table contains data values that are already in the indicator',
    detail: (found) => (
      <Examples
        lead={`You chose only ‘Add new data’, but ${facts(found.count, 'already exists', 'already exist')} in the indicator`}
        problem={found}
      />
    ),
    actions: REMOVE_EXISTING_ACTIONS,
  },
  hidden_existing_rows: {
    problem: 'Data table contains data values that are in the indicator but not shown',
    detail: (found) => (
      <>
        <Examples
          lead={`You chose only ‘Add new data’, but ${facts(found.count, 'already exists', 'already exist')} in the indicator`}
          problem={found}
        />
        <p className="govuk-body">
          The public cannot see these data values, because they are from before the date the
          indicator shows data from.
        </p>
      </>
    ),
    actions: REMOVE_EXISTING_ACTIONS,
  },
  new_rows: {
    problem: 'Data table contains data values that are not in the indicator',
    detail: (found) => (
      <Examples
        lead={`You did not choose ‘Add new data’, but ${facts(found.count, 'does not exist', 'do not exist')} in the indicator`}
        problem={found}
      />
    ),
    actions: [
      CHECK_FILE,
      'remove the facts that are not in the indicator from your data table and re-upload the data table',
      CHANGE_UPDATE,
    ],
  },
  added_cumulative_quarters: {
    problem: 'New data values cannot be added to this indicator',
    detail: (found) => (
      <>
        <p className="govuk-body">
          This indicator’s data values are for cumulative quarters, which a data table cannot
          describe.
        </p>
        <Examples
          lead={`${thereAre(found.count, 'row', 'rows')} in your data table that would add a new data value`}
          problem={found}
          format={row}
        />
      </>
    ),
    actions: [
      CHECK_FILE,
      'remove the new data values from your data table and re-upload the data table',
      'contact the service team if you need to add new data values',
    ],
  },
  missing_change_types: rowsContent(
    'Change types missing',
    'that change a data value but do not say in change_type if it is ‘revised’ or ‘corrected’',
  ),
  change_types_not_chosen: {
    ...rowsContent(
      'Change types do not match the type of update',
      'with a change_type that is not a type of update you chose',
    ),
    actions: [...FIX_ACTIONS, CHANGE_UPDATE],
  },
  unmatched_change_types: rowsContent(
    'Revised or corrected data values are not in the indicator',
    'with a change_type, but the indicator has no data value for their area code, period, sex, age and category',
  ),
};

/** The problem's title, as the problems table heads its row. A missing column names the column. */
export function dataTableProblemTitle(code: DataTableProblemCode, column = '[column]'): string {
  return code === 'missing_column' ? `${column} column missing` : CONTENT[code].problem;
}

/** A missing column is a row of its own, as each is its own fix. */
function missingColumnRows(problem: DataTableProblem): ProblemRow[] {
  return problem.items.map((column) => ({
    problem: dataTableProblemTitle('missing_column', column),
    detail: (
      <>
        <p className="govuk-body">Data table either:</p>
        <BulletList
          items={[
            `does not contain a ${column} column`,
            `has a ${column} column with a non-standard heading`,
          ]}
        />
      </>
    ),
    actions: FIX_ACTIONS,
  }));
}

/** The problems table's rows, in the order the API lists the problems. */
export function problemRows(problems: readonly DataTableProblem[]): ProblemRow[] {
  return problems.flatMap((problem) => {
    if (problem.code === 'missing_column') return missingColumnRows(problem);

    const content = CONTENT[problem.code];
    return [
      {
        problem: content.problem,
        detail: content.detail(problem),
        actions: content.actions,
      },
    ];
  });
}
