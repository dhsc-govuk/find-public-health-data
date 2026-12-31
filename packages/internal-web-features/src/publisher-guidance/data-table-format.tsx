import {
  DATA_TABLE_COLUMNS,
  DATA_TABLE_MAX_BYTES,
  DATA_TABLE_PROBLEM_CODES,
  DATA_TABLE_PROBLEM_ITEMS,
  DATA_TABLE_REFERENCE_LISTS,
  type DataTableColumn,
  type DataTableProblemCode,
  type DataTableReferenceList,
} from '@fphd/internal-api-features/contract';
import { A, InsetText } from '@fphd/ui';
import type { ReactNode } from 'react';

import { DATA_TABLE_TOO_SLOW } from '../indicator-data-table/loader.ts';
import { dataTableProblemTitle } from '../indicator-data-table/problem-content.tsx';
import { type GuidanceRow, GuidanceTable } from './guidance-table.tsx';
import { referenceDataPath } from './paths.ts';
import { referenceDataTable } from './reference-data.ts';

function Code({ children }: { children: string }) {
  return <code className="fphd-code">{children}</code>;
}

function BulletList({ children }: { children: ReactNode }) {
  return <ul className="govuk-list govuk-list--bullet">{children}</ul>;
}

/** The note that this guidance describes the service as built for private beta. */
export function DataTableIntroduction() {
  return (
    <>
      <InsetText>
        This section of the guidance reflects the current build of the service for private beta.
      </InsetText>
      <p className="govuk-body">
        Your indicator data table must be in one CSV file, with one row for each fact.
      </p>
      <p className="govuk-body">Before you upload your table, check that:</p>
      <BulletList>
        <li>the file is saved as a CSV, not as an Excel workbook</li>
        <li>
          the first row has the <A href="#data-table-columns">correct column headings</A>
        </li>
        <li>every row has an area code, a period start date and a period end date</li>
        <li>dates are written as YYYY-MM-DD, such as 2019-04-01</li>
        <li>numbers have no commas, units or symbols, such as 1234 rather than 1,234</li>
        <li>
          sexes, ages, categories and value notes are spelled as they are in the{' '}
          <A href="#reference-data">reference data lists</A>
        </li>
      </BulletList>
      <p className="govuk-body">
        When you upload the table, the service will check the file and tell you if there are any
        problems with it.
      </p>
    </>
  );
}

export function DataTableFileFormat() {
  return (
    <>
      <p className="govuk-body">
        The file must be a CSV file of up to {DATA_TABLE_MAX_BYTES / 1_000_000} MB. Excel and other
        spreadsheet formats are not accepted. Use ‘Save As’ and choose ‘CSV UTF-8’.
      </p>
      <p className="govuk-body">Ensure that you:</p>
      <BulletList>
        <li>put a cell in double quotes if it contains a comma</li>
        <li>
          use the same line endings throughout the file - Windows or Unix (including macOS) line
          endings both work
        </li>
      </BulletList>
    </>
  );
}

const IN_EVERY_ROW = 'Yes, in every row';

/** What each column holds, with an example, keyed so a new column cannot be left out. */
const COLUMN_GUIDANCE: Record<
  DataTableColumn,
  { required: string; holds: string; example: string }
> = {
  area_code: { required: IN_EVERY_ROW, holds: "The area's current code", example: 'E92000001' },
  period_start: {
    required: IN_EVERY_ROW,
    holds: 'First day of the period, YYYY-MM-DD',
    example: '2019-04-01',
  },
  period_end: {
    required: IN_EVERY_ROW,
    holds: 'Last day of the period, YYYY-MM-DD',
    example: '2020-03-31',
  },
  value: {
    required: 'Yes, but a cell may be empty',
    holds: 'The indicator value',
    example: '83.8',
  },
  count: { required: 'No', holds: 'Count', example: '1234' },
  numerator: { required: 'No', holds: 'Numerator', example: '1234' },
  denominator: { required: 'No', holds: 'Denominator', example: '56789' },
  lower_ci_95: { required: 'No', holds: 'Lower 95% confidence limit', example: '83.7' },
  upper_ci_95: { required: 'No', holds: 'Upper 95% confidence limit', example: '83.9' },
  lower_ci_998: { required: 'No', holds: 'Lower 99.8% confidence limit', example: '83.6' },
  upper_ci_998: { required: 'No', holds: 'Upper 99.8% confidence limit', example: '84.0' },
  sex: {
    required: 'No',
    holds: 'A sex from the reference data, or ‘Persons’ for all',
    example: 'Female',
  },
  age: {
    required: 'No',
    holds: 'An age from the reference data, or ‘All ages’',
    example: '15-19 yrs',
  },
  category_type: {
    required: 'Only with category',
    holds: 'The type of breakdown, from the reference data',
    example: 'Ethnic groups [4]',
  },
  category: {
    required: 'Only with category_type',
    holds: 'A value of that type, from the reference data',
    example: 'Asian',
  },
  value_note: {
    required: 'No',
    holds: 'A note from the reference data list of value notes',
    example: 'Value suppressed for disclosure control due to small count',
  },
  change_type: {
    required: 'Only when one update both revises and corrects data',
    holds: 'How the row changes a published value, ‘revised’ or ‘corrected’',
    example: 'corrected',
  },
};

export function DataTableColumns() {
  return (
    <>
      <p className="govuk-body">
        Only the headings below are recognised. You will not be able to upload a file with any other
        headings.
      </p>
      <GuidanceTable
        headings={['Heading', 'Required', 'What goes in it', 'Example']}
        labelledBy="data-table-columns"
        rows={DATA_TABLE_COLUMNS.map((column) => {
          const { required, holds, example } = COLUMN_GUIDANCE[column];
          return { header: column, cells: [required, holds, example] };
        })}
      />
    </>
  );
}

const PERIOD_EXAMPLES: readonly GuidanceRow[] = [
  { header: 'Financial year 2019/20', cells: ['2019-04-01', '2020-03-31'] },
  { header: 'Calendar year 2020', cells: ['2020-01-01', '2020-12-31'] },
  { header: 'Three years 2018 to 2020', cells: ['2018-01-01', '2020-12-31'] },
  { header: 'Quarter, April to June 2021', cells: ['2021-04-01', '2021-06-30'] },
];

const NAME_RULES: readonly GuidanceRow[] = [
  {
    header: 'sex',
    cells: [
      '‘Female’, ‘Male’, ‘Persons’, ‘Not known’, ‘Not specified’',
      'Use ‘Persons’, or leave the cell empty, for a figure for all sexes',
    ],
  },
  {
    header: 'age',
    cells: [
      'One of the ages in the list, such as ‘15-19 yrs’',
      'Use ‘All ages’, or leave the cell empty, for a figure for all ages',
    ],
  },
  {
    header: 'category_type and category',
    cells: [
      'Fill in both or neither',
      'The type must match the list exactly, including any number in square brackets, such as ‘Ethnic groups [4]’. The category must be one of that type’s values.',
    ],
  },
];

export function DataTableValues() {
  return (
    <>
      <h4 className="govuk-heading-s">Area codes</h4>
      <p className="govuk-body">
        Use the area’s current code, such as E92000001 for England. Codes are matched exactly, so
        capital letters matter. A code that is not in <Code>areas.csv</Code> is not accepted.
      </p>

      <h4 className="govuk-heading-s" id="data-table-periods">
        Periods
      </h4>
      <p className="govuk-body">
        Give every period as two dates, written YYYY-MM-DD. Both dates are part of the period, and
        the end cannot be before the start.
      </p>
      <GuidanceTable
        headings={['Period', 'period_start', 'period_end']}
        labelledBy="data-table-periods"
        rows={PERIOD_EXAMPLES}
      />
      <p className="govuk-body">Values such as ‘2019/20’ or ‘Q1 2021’ are not accepted.</p>

      <h4 className="govuk-heading-s">Numbers</h4>
      <p className="govuk-body">
        Write numbers as plain digits, with a minus sign or a decimal point if needed, such as
        ‘1234’, ‘-2.5’ or ‘0.75’. Leave the cell empty when there is no number.
      </p>
      <p className="govuk-body">You cannot use:</p>
      <BulletList>
        <li>thousands separators, such as ‘1,234’</li>
        <li>units or symbols, such as ‘12%’ or ‘£5’</li>
        <li>a point with no digit before it, such as ‘.5’</li>
        <li>a plus sign, such as ‘+1’</li>
        <li>words such as ‘NaN’, ‘Infinity’ or ‘suppressed’</li>
      </BulletList>
      <p className="govuk-body">
        To show why a value is missing, leave the cell empty and add a value note.
      </p>

      <h4 className="govuk-heading-s" id="data-table-names">
        Sex, age and category
      </h4>
      <p className="govuk-body">
        Names are matched to the <A href="#reference-data">reference data lists</A>. Capital letters
        and extra spaces are ignored, so ‘female’ matches ‘Female’, but the spelling must otherwise
        be the same.
      </p>
      <GuidanceTable
        headings={['Column', 'Options', 'Notes']}
        labelledBy="data-table-names"
        rows={NAME_RULES}
      />

      <h4 className="govuk-heading-s">Value notes</h4>
      <p className="govuk-body">
        A value note must match the whole text of a note in the list. Leave the cell empty when
        there is no note.
      </p>

      <h4 className="govuk-heading-s">One row for each fact</h4>
      <p className="govuk-body">
        Each row must have a different, unique combination of area code, period, sex, age and
        category.
      </p>
    </>
  );
}

const EXAMPLE_FILE = [
  'area_code,period_start,period_end,value,count,denominator,lower_ci_95,upper_ci_95,lower_ci_998,upper_ci_998,sex,age,category_type,category,value_note',
  'E92000001,2019-04-01,2020-03-31,7702.21,10235,132884,7086.03,8318.38,6716.32,8688.09,Persons,All ages,,,',
  'E92000001,2019-04-01,2020-03-31,648.15,1175,181285,596.30,700.00,565.19,731.11,Male,,,,',
  'E92000001,2019-04-01,2020-03-31,5091.01,4397,86368,4683.73,5498.29,4439.36,5742.65,Female,,,,',
  'E92000001,2019-04-01,2020-03-31,6014.58,12014,199748,5533.41,6495.74,5244.71,6784.44,,15-19 yrs,,,',
  'E92000001,2019-04-01,2020-03-31,2855.16,2386,83568,2626.75,3083.57,2489.70,3220.62,,,Ethnic groups [4],White,',
  'E92000001,2019-04-01,2020-03-31,,,,,,,,,,Ethnic groups [4],Mixed,Value suppressed for disclosure control due to small count',
].join('\n');

export function DataTableExample() {
  return (
    <>
      <p className="govuk-body">
        These rows are from a test file that passes every check. They show a total for England, a
        sex breakdown, an age breakdown, an ethnic group breakdown and a suppressed value with its
        note.
      </p>
      <section
        aria-label="Example file"
        className="fphd-guidance-file"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region needs focus to scroll by keyboard.
        tabIndex={0}
      >
        <pre>
          <code>{EXAMPLE_FILE}</code>
        </pre>
      </section>
    </>
  );
}

const REFERENCE_FILES: Record<DataTableReferenceList, string> = {
  sexes: 'Sexes',
  ages: 'Ages',
  categories: 'Category types and categories',
  'value-notes': 'Value notes',
  areas: 'Current areas',
};

export function DataTableReferenceData() {
  return (
    <>
      <p className="govuk-body">
        Area codes, sexes, ages, categories and value notes must match the service’s reference data.
        Download the lists below, which are the service’s current reference data.
      </p>
      <GuidanceTable
        headings={['List', 'Download', 'Columns']}
        labelledBy="reference-data"
        rows={DATA_TABLE_REFERENCE_LISTS.map((list) => ({
          header: REFERENCE_FILES[list],
          cells: [
            // A plain link, as the download is a file for the browser to save, not a page.
            <a className="govuk-link" href={referenceDataPath(list)} key="download">
              {`${list}.csv`}
            </a>,
            referenceDataTable(list, [])[0]?.join(', '),
          ],
        }))}
      />
      <p className="govuk-body">
        Copy names from the lists rather than typing them. Many category types share a name and
        differ only by the number in square brackets, such as ‘Ethnic groups [4]’ and ‘Ethnic groups
        [18]’. Each type has its own set of categories. Find the type whose categories match your
        breakdown, then use that type’s name exactly.
      </p>
      <p className="govuk-body">
        If a sex, age, category or value note you need is not in the lists, contact the service team
        before you upload. The service cannot add reference data from an upload.
      </p>
    </>
  );
}

/** What each problem means and how to fix it, keyed so a new problem cannot be left out. */
const PROBLEM_GUIDANCE: Record<DataTableProblemCode, { means: string; fix: string }> = {
  unreadable: {
    means: 'The file is not a CSV file, or has an unclosed quote',
    fix: 'Save it as CSV UTF-8 and upload it again',
  },
  missing_column: {
    means: 'A required column is missing or its heading is misspelled',
    fix: 'Add the column or correct its heading',
  },
  unrecognised_columns: {
    means: 'A heading is not in the list of columns',
    fix: 'Rename or remove the column',
  },
  repeated_columns: {
    means: 'Two columns have the same heading',
    fix: 'Remove or rename one of them',
  },
  unpaired_category: {
    means: 'One of the pair is missing from the headings or from a row',
    fix: 'Fill in both or neither',
  },
  no_rows: { means: 'The file has headings but no data', fix: 'Check you saved the right sheet' },
  wrong_cell_count: {
    means: 'A row has more or fewer cells than there are headings',
    fix: 'Check for unquoted commas inside cells',
  },
  missing_cells: {
    means: 'area_code, period_start or period_end is empty',
    fix: 'Fill them in on every row',
  },
  unmatched_area_codes: {
    means: 'A code is not a current area code, or one the live indicator’s data already has',
    fix: 'Check it against areas.csv',
  },
  invalid_periods: {
    means: 'A date is not YYYY-MM-DD, is not a real date or the period ends before it starts',
    fix: 'Correct the dates - Excel may have reformatted them',
  },
  unmatched_sexes: {
    means: 'A name is not in the list',
    fix: 'Copy the name from the reference data file',
  },
  unmatched_ages: {
    means: 'A name is not in the list',
    fix: 'Copy the name from the reference data file',
  },
  unmatched_categories: {
    means: 'A name is not in the list',
    fix: 'Copy the name from the reference data file',
  },
  unmatched_value_notes: {
    means: 'A name is not in the list',
    fix: 'Copy the name from the reference data file',
  },
  ambiguous_names: {
    means: 'Two reference records differ only in capital letters',
    fix: 'Contact the service team',
  },
  invalid_numbers: {
    means: 'A number has a separator, unit, symbol or words',
    fix: 'Remove them or leave the cell empty',
  },
  duplicate_rows: {
    means: 'Two rows have the same area, period, sex, age and category',
    fix: 'Remove the repeat or correct the breakdown',
  },
  unrecognised_change_types: {
    means: 'A change_type is not ‘revised’ or ‘corrected’',
    fix: 'Correct it or leave the cell empty',
  },
  existing_rows: {
    means: 'You chose only to add data, but the indicator already has some of the rows',
    fix: 'Remove those rows or change the type of update',
  },
  hidden_existing_rows: {
    means:
      'You chose only to add data, but the indicator already has some of the rows, from before the date it shows data from',
    fix: 'Remove those rows or change the type of update',
  },
  new_rows: {
    means: 'You did not choose to add data, but the indicator does not have some of the rows',
    fix: 'Remove those rows or change the type of update',
  },
  added_cumulative_quarters: {
    means: 'The indicator’s values are for cumulative quarters, so rows cannot be added to it',
    fix: 'Remove the new rows or contact the service team',
  },
  missing_change_types: {
    means: 'You chose to revise and correct data, but a changed row does not say which it is',
    fix: 'Fill in change_type on every changed row',
  },
  change_types_not_chosen: {
    means: 'A row is marked as revised or corrected, but you did not choose that type of update',
    fix: 'Correct change_type or change the type of update',
  },
  unmatched_change_types: {
    means: 'A row is marked as revised or corrected, but the indicator does not have it',
    fix: 'Check its area, period and breakdown, or leave change_type empty if it is new',
  },
};

export function DataTableProblems() {
  return (
    <>
      <p className="govuk-body">
        The service will check the whole file and list any problem it finds, with up to{' '}
        {DATA_TABLE_PROBLEM_ITEMS} examples of each. It will not add an uploaded file to the
        indicator if there are problems. You will need to fix the problems in your file and upload
        it again.
      </p>
      <GuidanceTable
        headings={['Problem shown', 'What it means', 'How to fix it']}
        labelledBy="data-table-problems"
        rows={[
          ...DATA_TABLE_PROBLEM_CODES.map((code) => ({
            header: dataTableProblemTitle(code),
            cells: [PROBLEM_GUIDANCE[code].means, PROBLEM_GUIDANCE[code].fix],
          })),
          {
            header: DATA_TABLE_TOO_SLOW,
            cells: ['The check did not finish in under a minute', 'Contact the service team'],
          },
        ]}
      />
    </>
  );
}

export function DataTableLimits() {
  return (
    <BulletList>
      <li>
        <strong>One file for each update:</strong> uploading another file to the same update
        replaces the one before it, so put all your changes in one file - for example, to add data
        for 2 years, include both years
      </li>
      <li>
        <strong>No removal of single rows:</strong> an update that adds, revises or corrects data
        keeps every row of the live indicator’s data that your file leaves out - to remove rows,
        choose ‘Replace all existing data’ and upload the complete correct file
      </li>
      <li>
        <strong>No cross-checks:</strong> the service does not currently check the data against the
        period type, sexes or ages you select in the metadata section of the service
      </li>
      <li>
        <strong>Large files:</strong> if the service takes more than a minute to check a file, it
        cannot be uploaded - contact the service team if this happens
      </li>
    </BulletList>
  );
}

export function DataTableContact({ mailbox }: { mailbox: string | undefined }) {
  return (
    <p className="govuk-body">
      For questions about formatting and uploading data tables, contact the service team
      {mailbox === undefined ? (
        '.'
      ) : (
        <>
          {' '}
          at <A href={`mailto:${mailbox}`}>{mailbox}</A>.
        </>
      )}
    </p>
  );
}
