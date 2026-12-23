import { A } from '@fphd/ui';

import { Example, GuidanceTable } from './guidance-table.tsx';
import type { GuidanceAnchor } from './paths.ts';

const OTHER_NOUN = 'If ‘Other’, enter a plural noun in lowercase letters, except for proper nouns.';

interface ValueTypeField {
  header: string;
  when: string;
  guidance: readonly string[];
  examples?: readonly (readonly string[])[];
}

const VALUE_TYPE_FIELDS: readonly ValueTypeField[] = [
  {
    header: 'Value type',
    when: 'All indicators',
    guidance: ['Select the appropriate value type for this indicator'],
    examples: [['Directly standardised rate']],
  },
  {
    header: 'What standard population has been used?',
    when: 'Directly standardised rate',
    guidance: [
      'Select between ‘2013 European Standard Population’ or ‘Other’. If ‘Other’, enter its name, the years it covers and who publishes it.',
    ],
    examples: [['World Health Organization (WHO) World Standard Population, 2000 to 2025']],
  },
  {
    header: 'Enter the standard or reference used for the standardisation calculation',
    when: 'Indirectly standardised proportion, rate or ratio',
    guidance: [
      'Enter the population the reference rates come from and the time period they cover.',
    ],
    examples: [['Age-specific rates for England, 2021 to 2023']],
  },
  {
    header: 'Is there a count?',
    when: 'Rates, proportions and ratios',
    guidance: ['Select ‘Yes’ if you publish a count with each value.'],
  },
  {
    header: 'What is the count measuring?',
    when: 'If there is a count',
    guidance: [`Select what is being counted, such as deaths or admissions. ${OTHER_NOUN}`],
    examples: [['hip fractures', 'Consumers see: ‘[number] hip fractures’']],
  },
  {
    header: 'Count is an estimate',
    when: 'If there is a count',
    guidance: [
      'Tick this box if the count was estimated rather than counted from records. For example, it comes from a sample survey or a statistical model.',
    ],
  },
  {
    header: 'What number is the rate per? What object is the rate per?',
    when: 'Crude, directly standardised and indirectly standardised rates',
    guidance: [
      'For the number, select the number the rate is multiplied by. Use the same number as in the indicator name, where relevant.',
      `For the object, select what the denominator measures, such as people or person years. ${OTHER_NOUN}`,
    ],
    examples: [
      ['Number: 100,000', 'Object: people', 'Consumers see: ‘[number] deaths per 100,000 people’'],
    ],
  },
  {
    header: 'Is the value measuring the same thing as the count?',
    when: 'Proportion that has a count',
    guidance: [
      'Select ‘Yes’ if the percentage is of the same thing the count measures. Select ‘No’ if it is of something else. You will then be asked what the value is measuring.',
    ],
    examples: [
      [
        'Yes: the count is children who are obese. The value is the percentage of children who are obese.',
      ],
      ['No: the count is deaths. The value is the percentage of admissions that end in death.'],
    ],
  },
  {
    header: 'What is the value measuring?',
    when: 'Mean, median, gap, slope index of inequality or relative index of inequality. Proportion with no count, or one that measures something other than the count.',
    guidance: [
      `Select the unit of the value, such as days or years. For a proportion, select what the percentage is of. ${OTHER_NOUN}`,
    ],
    examples: [['For mean length of stay in hospital: ‘days’', 'Consumers see: ‘[number] days’']],
  },
  {
    header: 'What object is the gap the difference of?',
    when: 'Gap',
    guidance: [
      `A gap is the difference between 2 values. Select what the 2 values are, such as life expectancies. ${OTHER_NOUN}`,
    ],
    examples: [
      [
        'Other: vaccination uptake rates',
        'Consumers see: ‘[number] percentage points between vaccination uptake rates’',
      ],
    ],
  },
  {
    header: 'Is the value a number or a percentage?',
    when: 'Ratio',
    guidance: [
      'Select ‘Number’ if your values are the ratio itself, such as 1.2. Select ‘Percentage’ if your values are the ratio multiplied by 100.',
    ],
    examples: [['Number: [number]', 'Percentage: [number]%']],
  },
];

function Paragraphs({ lines }: { lines: readonly string[] }) {
  return lines.map((line) => (
    <p className="govuk-body-s" key={line}>
      {line}
    </p>
  ));
}

export function DataAttributesIntroduction() {
  return (
    <p className="govuk-body">
      Your answers to these fields should match the data in your data table. Consumers see them in
      the ‘Data attributes’ section of the ‘About this indicator’ tab on the indicator page.
    </p>
  );
}

export function ValueTypesGuidance({ labelledBy }: { labelledBy: GuidanceAnchor }) {
  return (
    <>
      <p className="govuk-body">
        Your answers to this section build a preview of how counts and values will be described to
        consumers. Check that it reads correctly before you continue.
      </p>
      <GuidanceTable
        headings={['Field', 'When this is asked for', 'Guidance', 'Example']}
        labelledBy={labelledBy}
        rows={VALUE_TYPE_FIELDS.map(({ header, when, guidance, examples = [] }) => ({
          header,
          cells: [
            when,
            <Paragraphs key="guidance" lines={guidance} />,
            examples.map((lines) => (
              <Example key={lines.join()}>
                <Paragraphs lines={lines} />
              </Example>
            )),
          ],
        }))}
      />
    </>
  );
}

export function SexGenderAndEthnicityGuidance() {
  return (
    <p className="govuk-body">
      The characteristics collected for the indicator. If gender was collected for the indicator
      rather than sex, ensure you select the correct option. The system only currently has high
      level ethnicity groups.
    </p>
  );
}

export function AgesGuidance({ labelledBy }: { labelledBy: GuidanceAnchor }) {
  return (
    <>
      <p className="govuk-body">
        The ages of the people the indicator covers. Your answer should match the ages in the{' '}
        <code className="fphd-code">age</code> column of your data table.
      </p>
      <GuidanceTable
        headings={['Option', 'When to use it', 'What consumers see']}
        labelledBy={labelledBy}
        rows={[
          {
            header: 'All ages',
            cells: ['The indicator has no age limits', 'All ages'],
          },
          {
            header: 'Age range',
            cells: [
              <Paragraphs
                key="when"
                lines={[
                  'The indicator covers people between 2 ages, or above or below an age. Enter a lower limit, an upper limit or both. You can enter half years, such as ‘2.5’.',
                  'You only need to enter multiple ranges if they are not continuous. For example, ‘4 to 5 years’ and ‘10 to 11 years’.',
                ]}
              />,
              <Paragraphs
                key="seen"
                lines={[
                  'Both limits: 15 to 24 years',
                  'Lower limit only: 65 years and over',
                  'Upper limit only: Under 75 years',
                ]}
              />,
            ],
          },
          {
            header: 'Specific age',
            cells: [
              'The indicator covers people of one age only, such as children aged 5 years',
              '5 years',
            ],
          },
          {
            header: 'Other',
            cells: [
              <>
                None of the other options fits. Write the ages in the format set out in{' '}
                <A href="#vocabulary">Vocabulary and punctuation</A>
              </>,
              'Your text, as you wrote it',
            ],
          },
        ]}
      />
    </>
  );
}

export function TimePeriodsGuidance({ labelledBy }: { labelledBy: GuidanceAnchor }) {
  return (
    <>
      <p className="govuk-body">
        The type of time periods the indicator covers. Select every kind of period in your data
        table.
      </p>
      <GuidanceTable
        headings={['Option', 'When to use it', 'What consumers see']}
        labelledBy={labelledBy}
        rows={[
          {
            header: 'Periods of more than 1 year',
            cells: [
              'Each value covers 2 or more years together. Enter the number of years and select the year type.',
              '3-year calendar years (1 January to 31 December)',
            ],
          },
          {
            header: 'Single years',
            cells: [
              'Each value covers 1 year. Select the year type.',
              'Financial years (1 April to 31 March)',
            ],
          },
          { header: 'Quarters', cells: ['Each value covers 3 months', 'Quarters'] },
          { header: 'Months', cells: ['Each value covers 1 month', 'Months'] },
          {
            header: 'Specific date range',
            cells: [
              'Each value covers the same part of each year, such as a winter season. Enter the day and month it starts and ends.',
              '1 October to 31 March',
            ],
          },
        ]}
      />
      <p className="govuk-body">The year types are:</p>
      <ul className="govuk-list govuk-list--bullet">
        <li>calendar, from 1 January to 31 December</li>
        <li>financial, from 1 April to 31 March</li>
        <li>academic, from 1 September to 31 August</li>
        <li>ending a specified date, for years that end on any other date, such as 30 June</li>
      </ul>

      <h4 className="govuk-heading-s" id="data-attributes-rolling">
        Rolling time periods
      </h4>
      <p className="govuk-body">
        Time periods are rolling when each period overlaps the one before it. For example, 3-year
        periods of 2018 to 2020, 2019 to 2021 and 2020 to 2022 are rolling.
      </p>
      <p className="govuk-body">
        If your periods are rolling, select ‘Yes’. Then select the rolling frequency. This is how
        far each period moves on from the one before. In the example, it is ‘Years’.
      </p>
      <p className="govuk-body">
        Periods of more than 1 year that do not overlap are not rolling. For example, 2017 to 2019
        followed by 2020 to 2022.
      </p>
      <p className="govuk-body">
        In your data table, give each row the first and last day of its whole period. For 2018 to
        2020, use 2018-01-01 and 2020-12-31.
      </p>

      <h4 className="govuk-heading-s" id="data-attributes-cumulative">
        Cumulative values
      </h4>
      <p className="govuk-body">
        Values are cumulative when each value includes the periods before it. For example, a monthly
        count of cases since 1 April is cumulative. The June value includes the cases in April and
        May.
      </p>
      <p className="govuk-body">
        Select ‘Yes’ if your values are cumulative. Select ‘No’ if each value covers only its own
        period.
      </p>
    </>
  );
}

export function PolarityGuidance({ labelledBy }: { labelledBy: GuidanceAnchor }) {
  return (
    <>
      <p className="govuk-body">
        Polarity tells consumers whether a higher or lower value is better. The service uses
        polarity to describe the trend over the last 5 periods.
      </p>
      <GuidanceTable
        headings={['Option', 'When to use it', 'What consumers see']}
        labelledBy={labelledBy}
        rows={[
          {
            header: 'Higher is better',
            cells: [
              'A higher value is better, such as life expectancy',
              <Paragraphs
                key="seen"
                lines={[
                  'Polarity: ‘Higher values are better’',
                  'Trend: ‘Increasing and getting better’ or ‘Decreasing and getting worse’',
                ]}
              />,
            ],
          },
          {
            header: 'Lower is better',
            cells: [
              'A lower value is better, such as a mortality rate',
              <Paragraphs
                key="seen"
                lines={[
                  'Polarity: ‘Lower values are better’',
                  'Trend: ‘Increasing and getting worse’ or ‘Decreasing and getting better’',
                ]}
              />,
            ],
          },
          {
            header: 'Neither is better',
            cells: [
              'Values can be compared, but a higher value is not better or worse. For example, the percentage of people aged 65 years and over.',
              <Paragraphs
                key="seen"
                lines={[
                  'Polarity: ‘Higher values are neither better nor worse’',
                  'Trend: ‘Increasing’ or ‘Decreasing’',
                ]}
              />,
            ],
          },
          {
            header: 'No comparison should be made',
            cells: [
              'Values should not be compared, for example because the data was collected in different ways in different years',
              <Paragraphs
                key="seen"
                lines={[
                  'Polarity: ‘No comparison can be made between values’',
                  'Trend: ‘No comparison should be made’',
                ]}
              />,
            ],
          },
        ]}
      />
    </>
  );
}
