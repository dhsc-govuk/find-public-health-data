import { describe, expect, it } from 'vitest';

import { indicatorTaskKeySchema, indicatorTaskListSchema } from './indicator-workflow-contract.ts';

describe('indicatorTaskListSchema', () => {
  const tasks = Object.fromEntries(indicatorTaskKeySchema.options.map((key) => [key, 'completed']));
  const state = {
    indicator: {
      id: '00000000-0000-7000-8000-000000000001',
      shortId: 90366,
      name: 'An indicator',
      indicatorStatus: 'new',
      draftStatus: 'draft',
      draftSubmissionStatus: null,
      draftResponseKind: null,
      draftUpdateDecision: null,
    },
    isUpdate: false,
    canSubmit: true,
    tasks,
    changedTasks: [],
    review: null,
    draftUpdatedAt: '2026-10-22T09:30:00.123Z',
    editable: true,
    actions: ['submit'],
  };

  it('requires every task', () => {
    const { name: _name, ...withoutName } = tasks;

    expect(indicatorTaskListSchema.safeParse(state).success).toBe(true);
    expect(indicatorTaskListSchema.safeParse({ ...state, tasks: withoutName }).success).toBe(false);
  });

  it.each(['not_started', 'completed'])('accepts a task status of %s', (status) => {
    expect(
      indicatorTaskListSchema.safeParse({ ...state, tasks: { ...tasks, name: status } }).success,
    ).toBe(true);
  });

  it('refuses a status the vocabulary does not hold yet', () => {
    expect(
      indicatorTaskListSchema.safeParse({ ...state, tasks: { ...tasks, name: 'incomplete' } })
        .success,
    ).toBe(false);
  });

  it('refuses a task the API does not judge', () => {
    expect(
      indicatorTaskListSchema.safeParse({
        ...state,
        tasks: { ...tasks, 'not-a-task': 'completed' },
      }).success,
    ).toBe(false);
  });

  it('requires the indicator the tasks belong to', () => {
    const { indicator: _indicator, ...withoutIndicator } = state;

    expect(indicatorTaskListSchema.safeParse(withoutIndicator).success).toBe(false);
  });
});
