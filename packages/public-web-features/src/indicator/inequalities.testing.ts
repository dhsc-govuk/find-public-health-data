import type { IndicatorObservation, SelectedIndicator } from './loader.ts';
import { deprivation, indicatorDetail, observation, sex } from './view.testing.ts';

/**
 * England's figures by sex, ethnic group and deprivation. With `headlineSexes: false` the
 * indicator publishes its headline figures for all persons only, as 90632 does: Male and Female
 * then appear only within the breakdowns, and the Indicator tab offers no choice of sex.
 */
export function sexedInequalities({ headlineSexes = true } = {}): SelectedIndicator {
  const white = {
    type: 'Ethnic groups',
    value: 'White',
    dimensionClass: 'inequality',
    sortOrder: 1,
  } as const;
  const asian = { ...white, value: 'Asian', sortOrder: 2 };
  const point = (value: number, dimensions: IndicatorObservation['dimensions'], year = 2024) => ({
    ...observation(value, dimensions),
    fromDate: `${year}-01-01`,
    toDate: `${year}-12-31`,
  });
  const series = (sexValue: string, value: number, earlier?: number) => {
    const dimensions = sexValue ? [sex(sexValue)] : [];
    return [
      point(value, dimensions),
      point(value + 2, [...dimensions, white]),
      point(value + 4, [...dimensions, asian]),
      point(value + 6, [...dimensions, deprivation]),
      ...(earlier
        ? [point(value - 1, dimensions, earlier), point(value + 1, [...dimensions, white], earlier)]
        : []),
    ];
  };
  return {
    detail: {
      ...indicatorDetail(90632),
      ...(headlineSexes
        ? {}
        : {
            publishedGroupings: [
              { sex: null, age: 'All ages', yearRange: 1, periodKind: 'annual' as const },
            ],
          }),
    },
    areaData: [
      {
        areaCode: 'E92000001',
        areaName: 'England',
        observations: [
          ...series('', 50),
          ...series('Female', 20, 2023),
          ...series('Male', 40, 2022),
          point(28, [
            sex('Female'),
            { type: 'Disability', value: 'Disabled', dimensionClass: 'inequality', sortOrder: 1 },
          ]),
        ],
      },
    ],
  };
}

export function sparseDeciles(): SelectedIndicator {
  const period = { fromDate: '2022-04-01', toDate: '2023-03-31' };
  return {
    detail: indicatorDetail(108, { yearType: { value: 'financial', label: 'Financial' } }),
    areaData: [
      {
        areaCode: 'E92000001',
        areaName: 'England',
        observations: [
          { ...observation(50), ...period },
          {
            ...observation(11, [{ ...deprivation, value: 'Decile 1' }]),
            ...period,
            periodType: 'cumulative-quarter-2022-04-01',
          },
          {
            ...observation(92, [{ ...deprivation, value: 'Decile 2', sortOrder: 2 }]),
            ...period,
            periodType: '1-year',
          },
        ],
      },
    ],
  };
}
