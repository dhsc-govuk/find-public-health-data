import { describe, expect, it, vi } from 'vitest';

import { createReviewerOidsReader } from './reviewer-oids.ts';

describe('createReviewerOidsReader', () => {
  it('lists the members of every group, each once', async () => {
    const members: Record<string, string[]> = { reviewers: ['a', 'b'], developers: ['b', 'c'] };
    const read = createReviewerOidsReader(
      { memberIds: async (groupId) => members[groupId] ?? [] },
      ['reviewers', 'developers'],
    );

    expect(await read()).toEqual(['a', 'b', 'c']);
  });

  it('asks the directory each time, so someone who has left a group is left out', async () => {
    const memberIds = vi.fn().mockResolvedValueOnce(['a', 'b']).mockResolvedValueOnce(['b']);
    const read = createReviewerOidsReader({ memberIds }, ['reviewers']);

    expect(await read()).toEqual(['a', 'b']);
    expect(await read()).toEqual(['b']);
  });
});
