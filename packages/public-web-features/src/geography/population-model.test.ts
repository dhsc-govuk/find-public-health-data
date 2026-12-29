import { expect, it } from 'vitest';
import { observation, sex } from '../indicator/view.testing.ts';
import { populationModel } from './population-model.ts';

const bands = Array.from({ length: 19 }, (_, i) => ({
  type: 'Age',
  value: i === 18 ? '90+ yrs' : `${i * 5}-${i * 5 + 4} yrs`,
  sortOrder: i,
  dimensionClass: 'core',
  ageFrom: `P${i * 5}Y`,
  ...(i < 18 ? { ageUnder: `P${i * 5 + 5}Y` } : {}),
}));
const cornwall = {
  areaCode: 'E06000052',
  areaName: 'Cornwall',
  observations: [
    observation(583289),
    observation(282871, [sex('Male')]),
    ...bands.flatMap((age, i) => [
      observation(i === 1 ? 15019 : 10000, [sex('Male'), age]),
      observation(i === 1 ? 14271 : 10000, [age, sex('Female')]),
    ]),
  ],
};
const england = { ...cornwall, areaName: 'England', areaCode: 'E92000001' };
const region = { ...cornwall, areaName: 'South West', areaCode: 'E12000009' };

it('uses all-age Persons for both percentages and orders the five-year bands youngest first', () => {
  const model = populationModel([england, cornwall, region], cornwall.areaCode, region.areaCode);
  expect(model?.title).toBe('Resident population');
  expect(model?.source).toBe('Office for National Statistics, mid-year population estimates');
  expect(model?.summary).toContain('people living in Cornwall');
  expect(model?.year).toBe('2024');
  expect(model?.rows).toHaveLength(19);
  expect(model?.rows[1]).toEqual({
    age: '5 to 9',
    male: 15019,
    malePct: '2.57',
    female: 14271,
    femalePct: '2.45',
    englandMale: '2.57',
    englandFemale: '2.45',
  });
  expect(model?.rows.at(-1)?.age).toBe('90 and over');
  expect(model?.summary).toContain(
    '20.6% in the South West region and 20.6% in England. 11.9% were aged under 15',
  );
});

it('never fills holes in the latest period with older observations or compares across years', () => {
  const newer = {
    ...cornwall,
    observations: cornwall.observations.map((o) => ({
      ...o,
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    })),
  };
  expect(
    populationModel([newer, england, region], cornwall.areaCode, region.areaCode),
  ).toMatchObject({
    year: '2025',
    hasEngland: false,
    summary: expect.not.stringContaining('compared'),
  });
  expect(
    populationModel(
      [
        {
          ...cornwall,
          observations: [...newer.observations.slice(0, -1), ...cornwall.observations],
        },
      ],
      cornwall.areaCode,
    ),
  ).toBeNull();
});

it('requires a total and complete non-null counts for each sex, and omits England on its own page', () => {
  expect(populationModel([england], england.areaCode)?.hasEngland).toBe(false);
  expect(populationModel([], cornwall.areaCode)).toBeNull();
  expect(
    populationModel(
      [{ ...cornwall, observations: cornwall.observations.slice(1) }],
      cornwall.areaCode,
    ),
  ).toBeNull();
  expect(
    populationModel(
      [
        {
          ...cornwall,
          observations: cornwall.observations.map((o, i) => (i === 2 ? { ...o, value: null } : o)),
        },
      ],
      cornwall.areaCode,
    ),
  ).toBeNull();
});

const icb = {
  areaCode: 'E54000053',
  areaName: 'Devon',
  observations: [
    ...cornwall.observations.slice(0, -2),
    ...['90-94 yrs', '95+ yrs'].flatMap((value) =>
      ['Male', 'Female'].map((gender) =>
        observation(10000, [
          sex(gender),
          { type: 'Age', value, sortOrder: 0, dimensionClass: 'core' },
        ]),
      ),
    ),
  ].toReversed(),
};

it('orders 20 GP bands and drops England with a different final band while keeping the NHS region', () => {
  const nhs = { ...icb, areaCode: 'E40000007', areaName: 'South West' };
  const model = populationModel([icb, england, nhs], icb.areaCode, nhs.areaCode);
  expect(model?.rows).toHaveLength(20);
  expect(model?.rows.slice(-2).map(({ age }) => age)).toEqual(['90 to 94', '95 and over']);
  expect(model?.title).toBe('GP registered population');
  expect(model?.source).toBe('NHS England, Patients Registered at a GP Practice');
  expect(model?.summary).toContain('In 2024, 24.0% of people registered with a GP in Devon');
  expect(model?.summary).toContain('24.0% in the South West NHS region');
  expect(model?.summary).not.toContain('England');
  expect(model?.hasEngland).toBe(false);
  expect(model?.rows[0]?.englandMale).toBeUndefined();
});

it('rejects gaps and missing open-ended bands even when both sexes are absent', () => {
  for (const index of [0, 10]) {
    const observations = icb.observations.toSpliced(index, 2);
    expect(populationModel([{ ...icb, observations }], icb.areaCode)).toBeNull();
  }
});
