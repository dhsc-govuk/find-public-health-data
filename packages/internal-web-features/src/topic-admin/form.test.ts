import { describe, expect, it } from 'vitest';

import { parseTopicForm, readTopicForm } from './form.ts';

function formData(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.append(name, value);
  return data;
}

describe('readTopicForm', () => {
  it('returns what was typed, untrimmed, so the form can be re-rendered as submitted', () => {
    expect(readTopicForm(formData({ title: '  Air quality  ' }))).toEqual({
      title: '  Air quality  ',
    });
  });

  it('treats a name the browser did not send as empty', () => {
    expect(readTopicForm(new FormData())).toEqual({ title: '' });
  });
});

describe('parseTopicForm', () => {
  it('accepts a valid name and trims it', () => {
    expect(parseTopicForm(formData({ title: ' Air quality ' }))).toEqual({
      ok: true,
      values: { title: 'Air quality' },
    });
  });

  it.each([
    ['an empty name', '', 'Enter the name of the topic'],
    ['a whitespace-only name', '   ', 'Enter the name of the topic'],
    ['a name with no letters or numbers', '???', 'Enter a name that includes letters or numbers'],
  ])('rejects %s', (_case, title, message) => {
    expect(parseTopicForm(formData({ title }))).toEqual({
      ok: false,
      fieldErrors: { title: message },
    });
  });
});
