import { describe, expect, it } from 'vitest';

import { notFound } from './not-found.ts';

describe('notFound', () => {
  it('is a 404 with a plain Not Found body', async () => {
    const response = notFound();

    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Not Found');
  });
});
