import type { CatalogueEntry, GroupRows, Repositories } from '@fphd/db';
import { describe, expect, it } from 'vitest';

import { groupSelection, toIndicatorDetail } from './indicators.ts';

const entry = {
  detail: {
    shortId: 108,
    slug: 'under-75-mortality',
    name: 'Under 75 mortality',
    valueType: 'Directly standardised rate',
    polarity: 'lower-is-better',
    updateFrequency: 'every-n-years',
    updateFrequencyYears: 3,
    updateFrequencyText: null,
    updateFrequencyReason: null,
    dataUpdatedAt: null,
    dataSource: { name: 'Office for National Statistics', url: null },
    dataValues: [],
    topics: [
      {
        slug: 'heart-and-kidney-disease',
        title: 'Heart and kidney disease',
        subtopics: [{ slug: 'stroke', title: 'Stroke', isPrimary: true }],
      },
    ],
    classifications: [{ dimension: 'life_stage', slug: 'life-stage-adults', name: 'Adults' }],
  },
  answers: {
    hasCount: true,
    countMeasure: 'deaths',
    countMeasureDetail: null,
    countIsEstimate: false,
    ratePer: 100000,
    rateObject: 'people',
    rateObjectDetail: null,
    valueSameAsCount: null,
    valueMeasure: null,
    valueMeasureDetail: null,
    gapObject: null,
    gapObjectDetail: null,
    ratioFormat: null,
    timePeriods: ['multiple-years'],
    multipleYearsCount: 3,
    multipleYearsYearType: 'specified-end-date',
    multipleYearsEndDay: 31,
    multipleYearsEndMonth: 3,
    yearType: null,
    yearEndDay: null,
    yearEndMonth: null,
    dateRangeStartDay: null,
    dateRangeStartMonth: null,
    dateRangeEndDay: null,
    dateRangeEndMonth: null,
    rollingFrequency: 'years',
    valuesCumulative: false,
  },
  goals: [
    {
      lowerComparison: 'less-than',
      lowerValue: 100,
      upperComparison: null,
      upperValue: null,
      polarity: 'lower-is-better',
      policyDetail: null,
    },
  ],
  levels: [],
  periods: { count: 0, earliest: null, latest: null },
  dimensions: [
    { standardDimension: 'sex', typeSlug: null, valueSlug: 'm' },
    { standardDimension: 'sex', typeSlug: null, valueSlug: 'f' },
    { standardDimension: 'deprivation', typeSlug: 'imd2019-lsoa21-england', valueSlug: '1' },
    { standardDimension: null, typeSlug: 'tenure-4', valueSlug: 'owner-occupied' },
  ],
  notes: [],
} as unknown as CatalogueEntry;

describe('toIndicatorDetail', () => {
  it('gives the value type and data source slugs, and how often the data is updated', () => {
    expect(toIndicatorDetail(entry)).toMatchObject({
      valueType: 'directly-standardised-rate',
      updateFrequency: 'every-n-years',
      updateFrequencyYears: 3,
      dataSource: {
        slug: 'office-for-national-statistics',
        name: 'Office for National Statistics',
      },
    });
  });

  it("gives the publisher's answers about counts, values and time periods", () => {
    const detail = toIndicatorDetail(entry);

    expect(detail.counts).toEqual({ measure: 'deaths', measureDetail: null, isEstimate: false });
    expect(detail.values).toMatchObject({ ratePer: 100000, rateObject: 'people' });
    expect(detail.timePeriods).toEqual({
      kinds: ['multiple-years'],
      multipleYears: { years: 3, yearType: 'specified-end-date', yearEnd: '--03-31' },
      singleYears: null,
      dateRange: null,
      rollingFrequency: 'years',
      cumulative: false,
    });
  });

  it('lists every policy goal, with an empty upper band for a goal with one value', () => {
    expect(toIndicatorDetail(entry).policyGoals).toEqual([
      {
        lower: { value: 100, comparison: 'less-than' },
        upper: null,
        polarity: 'lower-is-better',
        policyDetail: null,
      },
    ]);
  });

  it('lists the indicator in each group, with subtopics under their topics', () => {
    expect(toIndicatorDetail(entry)).toMatchObject({
      topics: ['heart-and-kidney-disease', 'heart-and-kidney-disease--stroke'],
      lifeStages: ['adults'],
      indicatorTypes: [],
      breakdownsAvailable: ['sex', 'deprivation', 'tenure-4'],
    });
  });

  it('lists the dimensions the data uses, with schemes only for those that have them', () => {
    expect(toIndicatorDetail(entry).dimensions).toEqual([
      { slug: 'sex', schemes: [], values: ['f', 'm'] },
      { slug: 'deprivation', schemes: ['imd2019-lsoa21-england'], values: ['1'] },
      { slug: 'tenure-4', schemes: [], values: ['owner-occupied'] },
    ]);
  });
});

describe('groupSelection', () => {
  const groups: GroupRows = {
    topics: [],
    classifications: [
      { dimension: 'life_stage', slug: 'life-stage-adults', name: 'Adults' },
      { dimension: 'framework', slug: 'core20plus5', name: 'Core20PLUS5' },
    ],
    valueTypes: [{ name: 'Directly standardised rate' }, { name: 'Proportion' }],
    sources: [{ name: 'Office for National Statistics', url: null }],
  };
  const reference = { listGroups: async () => groups } as unknown as Repositories['reference'];

  it('turns public slugs into the values the database stores', async () => {
    expect(
      await groupSelection(
        {
          topic: 'diabetes,heart-and-kidney-disease--stroke',
          lifeStage: 'adults',
          framework: 'core20plus5',
          valueType: 'directly-standardised-rate',
          source: 'office-for-national-statistics',
          breakdownAvailable: 'sex',
        },
        reference,
      ),
    ).toEqual({
      topics: {
        topics: ['diabetes'],
        subtopics: [{ topic: 'heart-and-kidney-disease', subtopic: 'stroke' }],
      },
      classifications: { life_stage: ['life-stage-adults'], framework: ['core20plus5'] },
      valueTypes: ['Directly standardised rate'],
      sources: ['Office for National Statistics'],
      breakdowns: ['sex'],
    });
  });

  it('keeps a group whose slugs name nothing, so it matches no indicator', async () => {
    expect(
      await groupSelection({ lifeStage: 'no-such-stage', source: 'nobody' }, reference),
    ).toEqual({ classifications: { life_stage: [] }, sources: [] });
  });

  it('reads no reference lists for topics and breakdowns alone', async () => {
    const unused = {} as Repositories['reference'];

    expect(await groupSelection({ topic: 'diabetes', breakdownAvailable: 'sex' }, unused)).toEqual({
      topics: { topics: ['diabetes'], subtopics: [] },
      breakdowns: ['sex'],
    });
  });
});
