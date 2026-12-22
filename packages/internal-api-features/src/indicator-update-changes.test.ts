import { describe, expect, it } from 'vitest';

import { completeTaskListDraft, ons } from './indicator-task-list.testing.ts';
import type { IndicatorTaskAnswers } from './indicator-task-list.ts';
import { KNOWN_UPDATE_CHANGES, STALE_UPDATE_CHANGES } from './indicator-update-changes.testing.ts';
import {
  referencedIds,
  storedUpdateChanges,
  type UploadCounts,
  updateChanges,
} from './indicator-update-changes.ts';

const published: IndicatorTaskAnswers = { ...completeTaskListDraft, updateSummary: null };
const names = new Map([
  [ons.providerId, 'Office for National Statistics'],
  ['019fa38f-073f-764e-9ac6-1c4d03b10001', 'Mortality'],
  ['019fa38f-073f-764e-9ac6-1c4d03b10004', 'Smoking'],
]);

/** An upload loaded before its changes were counted, which holds `rowCount` data values. */
function uncounted(rowCount: number): UploadCounts {
  return {
    rowCount,
    addedCount: null,
    revisedCount: null,
    correctedCount: null,
    replacedCount: null,
    removedCount: null,
  };
}

function changesTo(submitted: Partial<IndicatorTaskAnswers>, upload?: UploadCounts) {
  return updateChanges({
    published,
    submitted: { ...published, updateSummary: 'Revised.', ...submitted },
    names,
    upload,
  });
}

describe('updateChanges', () => {
  it('lists only the update summary when no task differs', () => {
    expect(changesTo({})).toEqual([
      {
        task: 'update-summary',
        parts: [{ kind: 'value', field: 'updateSummary', value: 'Revised.' }],
      },
    ]);
  });

  it('gives free text before and after, for the words added and removed', () => {
    const [change] = changesTo({ rationale: 'A summary measure of health.' });

    expect(change).toEqual({
      task: 'definition-and-rationale',
      parts: [
        {
          kind: 'text',
          field: 'rationale',
          before: published.rationale,
          after: 'A summary measure of health.',
        },
      ],
    });
  });

  it('includes the description of an other frequency when it is given or cleared', () => {
    const updateFrequencyText = 'Academic year, published in winter.';
    const [added] = changesTo({ updateFrequency: 'other', updateFrequencyText });
    expect(added).toEqual({
      task: 'update-frequency',
      parts: [
        { kind: 'value', field: 'updateFrequency', value: 'Other' },
        { kind: 'text', field: 'updateFrequencyText', before: '', after: updateFrequencyText },
      ],
    });

    const [cleared] = updateChanges({
      published: { ...published, updateFrequency: 'other', updateFrequencyText },
      submitted: published,
      names,
      upload: undefined,
    });
    expect(cleared).toEqual({
      task: 'update-frequency',
      parts: [
        { kind: 'value', field: 'updateFrequency', value: 'Quarterly' },
        { kind: 'text', field: 'updateFrequencyText', before: updateFrequencyText, after: '' },
      ],
    });
  });

  it('gives the number of years between updates as it was entered', () => {
    const [change] = updateChanges({
      published: { ...published, updateFrequency: 'every-n-years', updateFrequencyYears: 2 },
      submitted: {
        ...published,
        updateFrequency: 'every-n-years',
        updateFrequencyYears: 3,
        updateSummary: 'Revised.',
      },
      names,
      upload: undefined,
    });
    expect(change).toEqual({
      task: 'update-frequency',
      parts: [{ kind: 'value', field: 'updateFrequencyYears', value: '3' }],
    });
  });

  it('gives the name as free text', () => {
    const [change] = changesTo({ name: 'Life expectancy at 65' });

    expect(change).toEqual({
      task: 'name',
      parts: [
        {
          kind: 'text',
          field: 'name',
          before: 'Life expectancy at birth',
          after: 'Life expectancy at 65',
        },
      ],
    });
  });

  it('gives a choice as its new value in the words its page offers', () => {
    const [change] = changesTo({ polarity: 'higher-is-better' });

    expect(change).toEqual({
      task: 'polarity',
      parts: [{ kind: 'value', field: 'polarity', value: 'Higher is better' }],
    });
  });

  it('gives a choice taken away as no value', () => {
    const [change] = changesTo({ hasExclusions: null });

    expect(change?.parts).toEqual([{ kind: 'value', field: 'hasExclusions', value: null }]);
  });

  it('names what a list refers to from the core data', () => {
    const smoking = '019fa38f-073f-764e-9ac6-1c4d03b10004';
    const [change] = changesTo({ topicIds: [...published.topicIds, smoking] });

    expect(change).toEqual({
      task: 'tagging',
      parts: [{ kind: 'value', field: 'topicIds', value: 'Mortality, Smoking' }],
    });
  });

  it('names each provider of data, with its source where it names one', () => {
    const births = { providerId: ons.providerId, sourceId: '019fa38f-073f-764e-9ac6-1c4d03b10005' };
    const [change] = updateChanges({
      published,
      submitted: { ...published, numeratorSources: [births, ons] },
      names: new Map([...names, [births.sourceId, 'Live births']]),
      upload: undefined,
    });

    expect(change).toEqual({
      task: 'format-and-sources',
      parts: [
        {
          kind: 'value',
          field: 'numeratorSources',
          value: 'Office for National Statistics: Live births, Office for National Statistics',
        },
      ],
    });
  });

  it('gives each data value with its sources, definition and disclosure control', () => {
    const [change] = updateChanges({
      published,
      submitted: {
        ...published,
        hasNumeratorDenominator: false,
        numeratorSources: [],
        numeratorDefinition: null,
        numeratorDisclosureControl: null,
        numeratorDisclosureControlDetail: null,
        denominatorSources: [],
        denominatorDefinition: null,
        denominatorDisclosureControl: null,
        denominatorDisclosureControlDetail: null,
        dataValues: [
          {
            sources: [ons],
            definition: 'Admissions',
            disclosureControl: 'yes',
            disclosureControlDetail: 'Rounded to 5',
          },
          {
            sources: [ons],
            definition: 'Population',
            disclosureControl: 'not-applicable',
            disclosureControlDetail: null,
          },
        ],
      },
      names,
      upload: undefined,
    });

    expect(change?.parts).toContainEqual({
      kind: 'value',
      field: 'dataValues',
      value:
        'Data value 1. Office for National Statistics. Admissions. Yes. Rounded to 5\n' +
        'Data value 2. Office for National Statistics. Population. Not applicable',
    });
  });

  it('counts what the upload of an update did to the data values, leaving out what it did not', () => {
    const counts = { ...uncounted(2094), addedCount: 12, correctedCount: 0, removedCount: 3 };
    const uploadBatchId = '019fa38f-073f-764e-9ac6-1c4d03b1cb94';
    const [part] = changesTo({ uploadBatchId }, { ...counts, revisedCount: 7, replacedCount: 0 });
    const [replacement] = changesTo(
      { uploadBatchId },
      { ...counts, revisedCount: 0, replacedCount: 40 },
    );

    expect(part?.parts).toEqual([
      { kind: 'data_values_added', count: 12 },
      { kind: 'data_values_revised', count: 7 },
      { kind: 'data_values_removed', count: 3 },
    ]);
    expect(replacement?.parts).toEqual([
      { kind: 'data_values_replaced', count: 40 },
      { kind: 'data_values_added', count: 12 },
      { kind: 'data_values_removed', count: 3 },
    ]);
  });

  it('counts every data value of an upload loaded without counts as replacing the live ones', () => {
    const [change] = changesTo(
      { uploadBatchId: '019fa38f-073f-764e-9ac6-1c4d03b1cb94' },
      uncounted(2094),
    );

    expect(change).toEqual({
      task: 'data-table',
      parts: [{ kind: 'data_values_replaced', count: 2094 }],
    });
  });

  it('gives the age ranges in words', () => {
    const [change] = changesTo({
      ageRanges: [
        { lowerLimit: 16, lowerLimitUnit: 'years', upperLimit: 64, upperLimitUnit: 'years' },
        { lowerLimit: null, lowerLimitUnit: null, upperLimit: 5, upperLimitUnit: 'years' },
      ],
    });

    expect(change?.parts).toEqual([
      { kind: 'value', field: 'ageRanges', value: '16 years to 64 years, Up to 5 years' },
    ]);
  });

  it('gives each policy goal as its bands, with its detail where it has one', () => {
    const [change] = changesTo({
      goals: [
        {
          lowerComparison: 'less-than',
          lowerValue: 2400,
          upperComparison: 'more-than-or-equal',
          upperValue: 3250.5,
          polarity: 'higher-is-better',
          policyDetail: 'The national ambition.',
        },
        {
          lowerComparison: 'less-than-or-equal',
          lowerValue: 5,
          upperComparison: null,
          upperValue: null,
          policyDetail: null,
          polarity: 'lower-is-better',
        },
      ],
    });

    expect(change?.task).toBe('benchmarking');
    expect(change?.parts).toContainEqual({
      kind: 'value',
      field: 'goals',
      value: '≥3250.5 is good, <2400 is bad (The national ambition.); ≤5 is good',
    });
  });

  it('names the research and statistics links added and removed, each on its own line', () => {
    const july = {
      url: 'https://www.gov.uk/government/statistics/profile-update-july-2026',
      linkText: 'Profile update: July 2026',
      addedInVersionId: '019fa38f-073f-764e-9ac6-1c4d03b10010',
      publishedAt: new Date('2026-07-10T09:30:00.000Z'),
    };
    const october = { ...july, url: `${july.url}-october`, linkText: 'Profile update: October' };
    const added = { addedInVersionId: null, publishedAt: null };
    const january = { url: `${july.url}-january`, linkText: 'January', ...added };
    const march = { url: `${july.url}-march`, linkText: 'March', ...added };

    const [change] = updateChanges({
      published: { ...published, researchLinks: [october, july] },
      submitted: {
        ...published,
        updateSummary: 'Revised.',
        hasResearchLink: true,
        researchLinks: [january, { ...october, ...added }, march],
      },
      names,
      upload: undefined,
    });

    expect(change).toEqual({
      task: 'research-and-statistics-links',
      parts: [
        { kind: 'value', field: 'researchLinksAdded', value: 'January\nMarch' },
        { kind: 'value', field: 'researchLinksRemoved', value: 'Profile update: July 2026' },
      ],
    });
  });

  it('ends with the summary for the public history and the information for reviewers', () => {
    const changes = changesTo({
      polarity: 'higher-is-better',
      updateSummaryForReviewers: 'Checked with the data owner.',
    });

    expect(changes.map(({ task }) => task)).toEqual(['polarity', 'update-summary']);
    expect(changes.at(-1)?.parts).toEqual([
      { kind: 'value', field: 'updateSummary', value: 'Revised.' },
      { kind: 'value', field: 'updateSummaryForReviewers', value: 'Checked with the data owner.' },
    ]);
  });
});

describe('storedUpdateChanges', () => {
  it('keeps the changes whose tasks and fields the update journey still asks', () => {
    expect(storedUpdateChanges(KNOWN_UPDATE_CHANGES)).toEqual(KNOWN_UPDATE_CHANGES);
  });

  it('keeps the counts of data values under the data table task alone', () => {
    const parts = [{ kind: 'data_values_added', count: 12 }];
    const dataTable = { task: 'data-table', parts };

    expect(storedUpdateChanges([dataTable, { task: 'polarity', parts }])).toEqual([dataTable]);
  });

  it('leaves out a change to a removed task, to a renamed field, or not a change at all', () => {
    expect(storedUpdateChanges([...STALE_UPDATE_CHANGES, ...KNOWN_UPDATE_CHANGES])).toEqual(
      KNOWN_UPDATE_CHANGES,
    );
  });

  it("keeps a task's known fields when another of its fields was renamed", () => {
    const publishedFrom = { kind: 'value', field: 'publishedFrom', value: '2020-01-01' };

    expect(
      storedUpdateChanges([
        {
          task: 'period-type',
          parts: [{ kind: 'value', field: 'periodType', value: 'Calendar year' }, publishedFrom],
        },
      ]),
    ).toEqual([{ task: 'period-type', parts: [publishedFrom] }]);
  });

  it('keeps the data values a data table replaced, and the name', () => {
    const changes = [
      { task: 'name', parts: [{ kind: 'text', field: 'name', before: 'Old', after: 'New' }] },
      { task: 'data-table', parts: [{ kind: 'data_values_replaced', count: 120 }] },
    ];

    expect(storedUpdateChanges(changes)).toEqual(changes);
  });
});

describe('referencedIds', () => {
  it('lists the core data the answers refer to, leaving out what they leave unanswered', () => {
    expect(referencedIds(published)).toEqual([
      published.ciMethodId,
      published.valueTypeId,
      ons.providerId,
      ons.providerId,
      ...published.topicIds,
      ...published.classifications.map(({ id }) => id),
    ]);
  });
});

it('shows a changed publication start date to reviewers', () => {
  expect(changesTo({ publishedFrom: '2020-01-01' })[0]).toEqual({
    task: 'period-type',
    parts: [{ kind: 'value', field: 'publishedFrom', value: '2020-01-01' }],
  });
});
