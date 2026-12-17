import { describe, expect, it } from 'vitest';

import { toFieldErrors } from './sections/indicator-section-contract.ts';
import { topicFieldSchema, topicUpdateSchema } from './topic-contract.ts';

describe('topicUpdateSchema', () => {
  it('takes the name without its surrounding spaces', () => {
    const result = topicUpdateSchema.safeParse({ title: ' Smoking ' });

    expect(result.success && result.data).toEqual({ title: 'Smoking' });
  });

  it.each([
    ['', 'Enter the name of the topic'],
    ['   ', 'Enter the name of the topic'],
    ['2024', 'Enter a name that is not only numbers'],
    ['!!!', 'Enter a name that includes letters or numbers'],
    ['Search', 'Enter a different name, this one is reserved for the service'],
  ])('refuses the name %o', (title, message) => {
    const result = topicUpdateSchema.safeParse({ title });

    expect(!result.success && toFieldErrors(result.error, topicFieldSchema)).toEqual({
      title: message,
    });
  });
});
