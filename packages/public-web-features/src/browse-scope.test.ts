import { expect, it } from 'vitest';
import { scopeTitleInSentence } from './browse-scope.ts';

it('lowercases a topic title mid-sentence', () => {
  expect(scopeTitleInSentence('topic', 'Diabetes')).toBe('diabetes');
});

it('keeps the capitals of a framework title mid-sentence', () => {
  expect(scopeTitleInSentence('framework', 'Public Health Outcomes Framework')).toBe(
    'Public Health Outcomes Framework',
  );
});
