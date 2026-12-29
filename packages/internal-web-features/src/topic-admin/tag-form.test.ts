import { describe, expect, it } from 'vitest';

import { addIntent, removeIntent } from '../form/list-form.ts';
import {
  indicatorsOffered,
  NO_SUBTOPIC,
  NO_TAGS,
  readTagIndicatorsForm,
  SELECT_INDICATOR,
  SELECT_SUBTOPIC,
  TAGGED_INDICATOR_FIELD,
  TAGGED_SUBTOPIC_FIELD,
  tagsOffered,
  withChosenIndicatorTakenIn,
  withIndicatorAdded,
  withIndicatorRemoved,
} from './tag-form.ts';

const asthma = { id: '00000000-0000-7000-8000-000000000011', name: 'Asthma admissions' };
const pollution = { id: '00000000-0000-7000-8000-000000000012', name: 'Air pollution' };
const pollen = { id: '00000000-0000-7000-8000-000000000021', title: 'Pollen' };

const withSubtopics = { taggable: [asthma, pollution], subtopics: [pollen] };
const withoutSubtopics = { taggable: [asthma, pollution], subtopics: [] };

function form(entries: [string, string][]): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

describe('readTagIndicatorsForm', () => {
  it('reads the list in the order added, with each indicator and its sub-topic or none', () => {
    const { intent, values } = readTagIndicatorsForm(
      form([
        [TAGGED_INDICATOR_FIELD, asthma.id],
        [TAGGED_SUBTOPIC_FIELD, pollen.id],
        [TAGGED_INDICATOR_FIELD, pollution.id],
        [TAGGED_SUBTOPIC_FIELD, ''],
        ['addIndicator', ''],
        ['addSubtopic', NO_SUBTOPIC],
      ]),
    );

    expect(intent).toEqual({ to: 'continue' });
    expect(values).toEqual({
      tags: [
        { indicatorId: asthma.id, subtopicId: pollen.id },
        { indicatorId: pollution.id, subtopicId: null },
      ],
      addIndicator: '',
      addSubtopic: NO_SUBTOPIC,
    });
  });

  it('reads which button sent the form', () => {
    expect(readTagIndicatorsForm(form([['intent', addIntent()]])).intent).toEqual({ to: 'add' });
    expect(readTagIndicatorsForm(form([['intent', removeIntent(1)]])).intent).toEqual({
      to: 'remove',
      index: 1,
    });
  });

  it('reads a form with nothing on it as an empty list', () => {
    expect(readTagIndicatorsForm(form([])).values).toEqual(NO_TAGS);
  });
});

describe('withIndicatorAdded', () => {
  it('adds the indicator under the sub-topic chosen, and clears both selects', () => {
    const state = withIndicatorAdded(
      { tags: [], addIndicator: asthma.id, addSubtopic: pollen.id },
      withSubtopics,
    );

    expect(state).toEqual({
      values: {
        tags: [{ indicatorId: asthma.id, subtopicId: pollen.id }],
        addIndicator: '',
        addSubtopic: '',
      },
      fieldErrors: {},
    });
  });

  it('adds the indicator under no sub-topic when No sub-topic is chosen', () => {
    const state = withIndicatorAdded(
      { tags: [], addIndicator: asthma.id, addSubtopic: NO_SUBTOPIC },
      withSubtopics,
    );

    expect(state.values.tags).toEqual([{ indicatorId: asthma.id, subtopicId: null }]);
  });

  it('asks no sub-topic question of a topic with no sub-topics', () => {
    const state = withIndicatorAdded(
      { tags: [], addIndicator: asthma.id, addSubtopic: '' },
      withoutSubtopics,
    );

    expect(state).toMatchObject({
      values: { tags: [{ indicatorId: asthma.id, subtopicId: null }] },
      fieldErrors: {},
    });
  });

  it('refuses an Add with nothing chosen, keeping the list and the choices', () => {
    const values = {
      tags: [{ indicatorId: pollution.id, subtopicId: null }],
      addIndicator: '',
      addSubtopic: '',
    };

    expect(withIndicatorAdded(values, withSubtopics)).toEqual({
      values,
      fieldErrors: { addIndicator: SELECT_INDICATOR, addSubtopic: SELECT_SUBTOPIC },
    });
  });

  it.each([
    ['already added', asthma.id],
    ['not offered', '00000000-0000-7000-8000-0000000000ff'],
  ])('refuses an indicator %s', (_case, addIndicator) => {
    const state = withIndicatorAdded(
      {
        tags: [{ indicatorId: asthma.id, subtopicId: null }],
        addIndicator,
        addSubtopic: NO_SUBTOPIC,
      },
      withSubtopics,
    );

    expect(state.fieldErrors).toEqual({ addIndicator: SELECT_INDICATOR });
    expect(state.values.tags).toHaveLength(1);
  });

  it('refuses a sub-topic the topic does not have', () => {
    const state = withIndicatorAdded(
      { tags: [], addIndicator: asthma.id, addSubtopic: '00000000-0000-7000-8000-0000000000ff' },
      withSubtopics,
    );

    expect(state.fieldErrors).toEqual({ addSubtopic: SELECT_SUBTOPIC });
  });
});

describe('withIndicatorRemoved', () => {
  it('removes the indicator at the index', () => {
    const state = withIndicatorRemoved(
      {
        tags: [
          { indicatorId: asthma.id, subtopicId: null },
          { indicatorId: pollution.id, subtopicId: null },
        ],
        addIndicator: '',
        addSubtopic: '',
      },
      0,
      withoutSubtopics,
    );

    expect(state.values.tags).toEqual([{ indicatorId: pollution.id, subtopicId: null }]);
  });

  it('removes the row the page drew at the index when an earlier row is no longer offered', () => {
    const state = withIndicatorRemoved(
      {
        tags: [
          { indicatorId: asthma.id, subtopicId: null },
          { indicatorId: pollution.id, subtopicId: null },
        ],
        addIndicator: '',
        addSubtopic: '',
      },
      1,
      { taggable: [pollution], subtopics: [] },
    );

    expect(state.values.tags).toEqual([]);
  });
});

describe('withChosenIndicatorTakenIn', () => {
  it('takes in an indicator chosen but not added', () => {
    const state = withChosenIndicatorTakenIn(
      {
        tags: [{ indicatorId: pollution.id, subtopicId: null }],
        addIndicator: asthma.id,
        addSubtopic: pollen.id,
      },
      withSubtopics,
    );

    expect(state.values.tags).toEqual([
      { indicatorId: pollution.id, subtopicId: null },
      { indicatorId: asthma.id, subtopicId: pollen.id },
    ]);
  });

  it('refuses an indicator chosen without its sub-topic', () => {
    const state = withChosenIndicatorTakenIn(
      { tags: [], addIndicator: asthma.id, addSubtopic: '' },
      withSubtopics,
    );

    expect(state.fieldErrors).toEqual({ addSubtopic: SELECT_SUBTOPIC });
  });

  it('keeps the list as it stands when nothing is chosen', () => {
    const values = {
      tags: [{ indicatorId: pollution.id, subtopicId: null }],
      addIndicator: '',
      addSubtopic: '',
    };

    expect(withChosenIndicatorTakenIn(values, withSubtopics)).toEqual({
      values,
      fieldErrors: {},
    });
  });
});

describe('what the page offers', () => {
  it('leaves out of the list an indicator or sub-topic no longer offered', () => {
    expect(
      tagsOffered(
        [
          { indicatorId: asthma.id, subtopicId: pollen.id },
          { indicatorId: pollution.id, subtopicId: pollen.id },
          { indicatorId: '00000000-0000-7000-8000-0000000000ff', subtopicId: null },
        ],
        { taggable: [asthma, pollution], subtopics: [] },
      ),
    ).toEqual([]);
  });

  it('offers in the select only the indicators not yet added', () => {
    expect(
      indicatorsOffered([asthma, pollution], [{ indicatorId: asthma.id, subtopicId: null }]),
    ).toEqual([pollution]);
  });
});
