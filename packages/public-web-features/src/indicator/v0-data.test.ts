import type { V0DataRow, V0Dimension } from '@fphd/public-api-features/v0/contract';
import { describe, expect, it } from 'vitest';

import { dimensionSlugsOf, v0AreaData } from './v0-data.ts';

function row(overrides: Partial<V0DataRow> = {}): V0DataRow {
  return {
    indicator: { shortId: 108, slug: 'mortality', name: 'Mortality' },
    area: { code: 'E92000001', name: 'England', type: 'england', validFrom: null, validTo: null },
    fromDate: '2024-01-01',
    toDate: '2024-12-31',
    cumulative: false,
    sex: null,
    age: null,
    ageFrom: null,
    ageUnder: null,
    deprivation: null,
    deprivationGroups: null,
    deprivationScheme: null,
    ethnicity: null,
    ethnicityScheme: null,
    socioeconomicGroup: null,
    socioeconomicGroupScheme: null,
    religion: null,
    religionScheme: null,
    sexuality: null,
    sexualityScheme: null,
    category1Type: null,
    category1: null,
    value: 12,
    lowerCi95: null,
    upperCi95: null,
    lowerCi998: null,
    upperCi998: null,
    count: null,
    numerator: null,
    denominator: null,
    note: null,
    benchmark: { code: null },
    comparedToBenchmark: null,
    ...overrides,
  };
}

const sex: V0Dimension = {
  slug: 'sex',
  name: 'Sex',
  standard: true,
  hasSchemes: false,
  schemes: [],
  values: [
    { slug: 'm', name: 'Male' },
    { slug: 'f', name: 'Female' },
  ],
};

const ethnicity: V0Dimension = {
  slug: 'ethnicity',
  name: 'Ethnicity',
  standard: true,
  hasSchemes: true,
  schemes: [
    { slug: 'broad-7', name: 'Ethnic groups', values: [{ slug: 'asian', name: 'Asian' }] },
    { slug: 'nhs-2001-17', name: 'Ethnic groups', values: [{ slug: 'indian', name: 'Indian' }] },
  ],
  values: [],
};

const deprivation: V0Dimension = {
  slug: 'deprivation',
  name: 'Deprivation',
  standard: true,
  hasSchemes: true,
  schemes: [
    {
      slug: 'imd2019-lsoa21-england',
      name: 'LSOA21 deprivation deciles in England (IMD2019)',
      values: [
        { slug: '1', name: 'Most deprived decile' },
        { slug: '2', name: 'Second most deprived decile' },
      ],
    },
  ],
  values: [],
};

function observationsOf(rows: V0DataRow[], dimensions: V0Dimension[] = []) {
  const [area] = v0AreaData(rows, {
    areas: [{ code: 'E92000001', name: 'England' }],
    dimensions,
    noteTexts: new Map([['p', 'Value is provisional']]),
  });
  return area?.observations ?? [];
}

describe('v0AreaData', () => {
  it('names a cumulative period type by the quarter it starts, and leaves others without one', () => {
    const [cumulative, annual] = observationsOf([
      row({ cumulative: true, fromDate: '2024-04-01' }),
      row(),
    ]);

    expect(cumulative?.periodType).toBe('cumulative-quarter-2024-04-01');
    expect(annual).not.toHaveProperty('periodType');
  });

  it('takes the numerator as the count where a row has no count', () => {
    const [observation] = observationsOf([row({ numerator: 40 })]);

    expect(observation?.count).toBe(40);
  });

  it("gives a note its text from the indicator's value notes", () => {
    const [observation] = observationsOf([row({ note: 'p' })]);

    expect(observation?.notes).toEqual([{ text: 'Value is provisional', category: 'p' }]);
  });

  it('classes sex as core and every other breakdown as an inequality, by type name', () => {
    const [observation] = observationsOf(
      [row({ sex: 'f', ethnicity: 'asian', ethnicityScheme: 'broad-7' })],
      [sex, ethnicity],
    );

    expect(observation?.dimensions).toEqual([
      { type: 'Ethnic groups', value: 'Asian', dimensionClass: 'inequality', sortOrder: 1 },
      { type: 'Sex', value: 'Female', dimensionClass: 'core', sortOrder: 2 },
    ]);
  });

  it('names the scheme of each type where the rows use two schemes with one name', () => {
    const observations = observationsOf(
      [
        row({ ethnicity: 'asian', ethnicityScheme: 'broad-7' }),
        row({ ethnicity: 'indian', ethnicityScheme: 'nhs-2001-17' }),
      ],
      [ethnicity],
    );

    expect(observations.map(({ dimensions }) => dimensions[0]?.type)).toEqual([
      'Ethnic groups (broad-7)',
      'Ethnic groups (nhs-2001-17)',
    ]);
  });

  it('places a deprivation group by its number', () => {
    const [observation] = observationsOf(
      [row({ deprivation: 2, deprivationGroups: 10, deprivationScheme: 'imd2019-lsoa21-england' })],
      [deprivation],
    );

    expect(observation?.dimensions).toEqual([
      {
        type: 'LSOA21 deprivation deciles in England (IMD2019)',
        value: 'Second most deprived decile',
        dimensionClass: 'inequality',
        sortOrder: 2,
      },
    ]);
  });

  it('gives an area with no rows no observations', () => {
    expect(observationsOf([row({ area: { ...row().area, code: 'E12000001' } })])).toEqual([]);
  });
});

describe('dimensionSlugsOf', () => {
  it('names each dimension the rows use once, including a custom one by its type', () => {
    expect(
      dimensionSlugsOf([
        row({ sex: 'm', deprivation: 1, deprivationScheme: 'imd2019-lsoa21-england' }),
        row({ sex: 'f', category1Type: 'disability', category1: 'disabled' }),
      ]),
    ).toEqual(['deprivation', 'disability', 'sex']);
  });
});
