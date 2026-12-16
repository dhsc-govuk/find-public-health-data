import { expect, it } from 'vitest';
import { defaultSort, scopeAllowsSort, scopeTitleInSentence } from './browse-scope.ts';

it('lowercases a topic title mid-sentence', () => {
  expect(scopeTitleInSentence('topic', 'Diabetes')).toBe('diabetes');
});

it('keeps the capitals of a framework title mid-sentence', () => {
  expect(scopeTitleInSentence('framework', 'Public Health Outcomes Framework')).toBe(
    'Public Health Outcomes Framework',
  );
});

it('sorts by subtopic only where the scope has subtopics', () => {
  expect(defaultSort('topic')).toBe('subtopic-asc');
  expect(defaultSort('framework')).toBe('name-asc');
  expect(scopeAllowsSort('topic', 'subtopic-desc')).toBe(true);
  expect(scopeAllowsSort('framework', 'subtopic-desc')).toBe(false);
  expect(scopeAllowsSort('framework', 'name-desc')).toBe(true);
});
