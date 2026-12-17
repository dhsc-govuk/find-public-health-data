import { describe, expect, it } from 'vitest';

import {
  indicatorAccess,
  indicatorFieldSchema,
  indicatorNameSchema,
} from './indicator-contract.ts';
import { toFieldErrors } from './sections/indicator-section-contract.ts';

describe('indicatorAccess', () => {
  it('takes the team and the ids of the assigned reviewers', () => {
    const teamId = '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5b';
    const reviewer = { id: '019a1b2c-3d4e-7f60-8a9b-0c1d2e3f4a5c', name: 'Jamie Evans' };

    expect(indicatorAccess({ teamId, draftReviewers: [reviewer] })).toEqual({
      teamId,
      reviewerIds: [reviewer.id],
    });
  });
});

describe('indicatorNameSchema', () => {
  it('takes the name as typed, without its surrounding spaces', () => {
    const result = indicatorNameSchema.safeParse({ name: '  Life expectancy at birth  ' });

    expect(result.success && result.data).toEqual({ name: 'Life expectancy at birth' });
  });

  it.each(['', '   '])('asks for a name when %o is submitted', (name) => {
    const result = indicatorNameSchema.safeParse({ name });

    expect(result.success).toBe(false);
    expect(!result.success && toFieldErrors(result.error, indicatorFieldSchema)).toEqual({
      name: 'Enter the name of the indicator',
    });
  });

  it.each(['108', ' 2024 ', '2,024'])('refuses %o, which would read as a short id', (name) => {
    const result = indicatorNameSchema.safeParse({ name });

    expect(result.success).toBe(false);
    expect(!result.success && toFieldErrors(result.error, indicatorFieldSchema)).toEqual({
      name: 'Enter a name that is not only numbers',
    });
  });

  it.each(['!!!', '???  %%%'])('refuses %o, which leaves no slug at all', (name) => {
    const result = indicatorNameSchema.safeParse({ name });

    expect(result.success).toBe(false);
    expect(!result.success && toFieldErrors(result.error, indicatorFieldSchema)).toEqual({
      name: 'Enter a name that includes letters or numbers',
    });
  });

  it.each(['search', 'Compare', 'facets'])('refuses %o, which the service uses', (name) => {
    const result = indicatorNameSchema.safeParse({ name });

    expect(result.success).toBe(false);
    expect(!result.success && toFieldErrors(result.error, indicatorFieldSchema)).toEqual({
      name: 'Enter a different name, this one is reserved for the service',
    });
  });

  it.each(['Covid-19 deaths', '2024 births', 'Obesity', 'life-expectancy'])(
    'accepts %o',
    (name) => {
      expect(indicatorNameSchema.safeParse({ name }).success).toBe(true);
    },
  );

  it('accepts a name of 300 characters, measured once trimmed', () => {
    const name = ` ${'a'.repeat(300)} `;

    expect(indicatorNameSchema.safeParse({ name }).success).toBe(true);
  });

  it('refuses a name of 301 characters', () => {
    const result = indicatorNameSchema.safeParse({ name: 'a'.repeat(301) });

    expect(result.success).toBe(false);
    expect(!result.success && toFieldErrors(result.error, indicatorFieldSchema)).toEqual({
      name: 'Indicator name must be 300 characters or fewer',
    });
  });

  it('rejects a submission with no name at all', () => {
    expect(indicatorNameSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a name that is not text', () => {
    expect(indicatorNameSchema.safeParse({ name: 108 }).success).toBe(false);
  });
});
