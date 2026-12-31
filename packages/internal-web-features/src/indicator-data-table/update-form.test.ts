import { describe, expect, it } from 'vitest';

import { readUpdateChoice, updateKindsIn, updateValuesOf } from './update-form.ts';

function form(...entries: [string, string][]): FormData {
  const formData = new FormData();
  for (const [name, value] of entries) formData.append(name, value);
  return formData;
}

describe('readUpdateChoice', () => {
  it.each<[string, [string, string][], string[]]>([
    ['one kind', [['updateKind', 'add']], ['add']],
    [
      'every kind',
      [
        ['updateKind', 'correct'],
        ['updateKind', 'revise'],
        ['updateKind', 'add'],
      ],
      ['add', 'revise', 'correct'],
    ],
  ])('chooses %s of those that change part of the data', (_case, ticked, kinds) => {
    expect(readUpdateChoice(form(['dataTableUpdate', 'part'], ...ticked))).toEqual({
      ok: true,
      kinds,
    });
  });

  it('chooses to replace all the data, ignoring kinds ticked without JavaScript', () => {
    expect(readUpdateChoice(form(['dataTableUpdate', 'replace'], ['updateKind', 'add']))).toEqual({
      ok: true,
      kinds: ['replace'],
    });
  });

  it('asks for the update when none is chosen, keeping the kinds ticked', () => {
    expect(readUpdateChoice(form(['updateKind', 'add']))).toEqual({
      ok: false,
      failure: {
        values: { dataTableUpdate: '', updateKind: ['add'] },
        fieldErrors: { dataTableUpdate: 'Select what data table update you need to make' },
      },
    });
  });

  it.each([
    ['none is ticked', []],
    ['the only one ticked is not on the page', [['updateKind', 'replace']]],
  ] as [string, [string, string][]][])('asks for at least one kind when %s', (_case, ticked) => {
    expect(readUpdateChoice(form(['dataTableUpdate', 'part'], ...ticked))).toEqual({
      ok: false,
      failure: {
        values: { dataTableUpdate: 'part', updateKind: [] },
        fieldErrors: { updateKind: 'Select at least one type of data table update' },
      },
    });
  });
});

describe('updateValuesOf', () => {
  it('shows the answers that chose the kinds', () => {
    expect(updateValuesOf([])).toEqual({ dataTableUpdate: '', updateKind: [] });
    expect(updateValuesOf(['replace'])).toEqual({ dataTableUpdate: 'replace', updateKind: [] });
    expect(updateValuesOf(['add', 'correct'])).toEqual({
      dataTableUpdate: 'part',
      updateKind: ['add', 'correct'],
    });
  });
});

describe('updateKindsIn', () => {
  it.each([
    ['', []],
    ['?updateKinds=add', ['add']],
    ['?updateKinds=add.correct', ['add', 'correct']],
    ['?updateKinds=replace.add', []],
    ['?updateKinds=remove', []],
  ])('reads %j as %j', (query, kinds) => {
    expect(updateKindsIn(new Request(`https://internal.test/${query}`))).toEqual(kinds);
  });
});
