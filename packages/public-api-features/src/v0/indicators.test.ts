import type { CatalogueEntry } from '@fphd/db';
import { describe, expect, it } from 'vitest';

import { toIndicatorDetail } from './indicators.ts';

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

  it('lists topics, subtopics and classifications as tags', () => {
    expect(toIndicatorDetail(entry).tags).toEqual([
      {
        slug: 'heart-and-kidney-disease',
        name: 'Heart and kidney disease',
        type: 'topic',
        parent: null,
      },
      {
        slug: 'heart-and-kidney-disease-stroke',
        name: 'Stroke',
        type: 'subtopic',
        parent: 'heart-and-kidney-disease',
      },
      { slug: 'life-stage-adults', name: 'Adults', type: 'life-stage', parent: null },
    ]);
  });

  it('lists the dimensions the data uses, with schemes only for those that have them', () => {
    expect(toIndicatorDetail(entry).dimensions).toEqual([
      { slug: 'sex', schemes: [], values: ['f', 'm'] },
      { slug: 'deprivation', schemes: ['imd2019-lsoa21-england'], values: ['1'] },
      { slug: 'tenure-4', schemes: [], values: ['owner-occupied'] },
    ]);
  });
});
