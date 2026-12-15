import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient, type FakeApiClient, refused } from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { SHOWN_VERSION, savedSection } from '../testing.ts';
import { loadQaConfirmation, saveQaConfirmation } from './loader.ts';

const id = '00000000-0000-7000-8000-000000000001';
const SECTION = `/api/internal/indicators/${id}/qa-confirmation` as const;
const PAGE = `https://internal.test/publish/indicators/${id}/qa-confirmation`;

function context(api: FakeApiClient) {
  const provider = new RouterContextProvider();
  provider.set(apiContext, api);
  return provider;
}

function load(api: FakeApiClient) {
  return loadQaConfirmation({
    context: context(api),
    params: { id },
    request: new Request(PAGE),
  } as never);
}

function save(api: FakeApiClient, body: Record<string, string>) {
  return saveQaConfirmation({
    context: context(api),
    params: { id },
    request: new Request(PAGE, {
      method: 'POST',
      body: new URLSearchParams({ ...body, version: SHOWN_VERSION }),
    }),
  } as never);
}

describe('loadQaConfirmation', () => {
  it.each([
    [null, ''],
    ['yes', 'yes'],
  ])(
    'fills the form from a stored %s, beside whether the draft is an update',
    async (stored, shown) => {
      const outcome = await load(
        createFakeApiClient({
          [`GET ${SECTION}`]: {
            answers: { qaConfirmed: stored },
            version: SHOWN_VERSION,
            isUpdate: true,
            changeRefusal: null,
          },
        }),
      );

      expect(outcome).toEqual({
        id,
        values: { qaConfirmed: shown },
        version: SHOWN_VERSION,
        isUpdate: true,
      });
    },
  );
});

describe('saveQaConfirmation', () => {
  it('saves an unticked box as not done and returns to the task list', async () => {
    const api = createFakeApiClient({ [`PUT ${SECTION}`]: savedSection });

    const outcome = await save(api, {});

    expect(outcome).toBeInstanceOf(Response);
    expect((outcome as Response).headers.get('Location')).toBe(
      `/publish/indicators/${id}/task-list`,
    );
    expect(api.calls).toEqual([
      expect.objectContaining({ body: { answers: { qaConfirmed: '' }, version: SHOWN_VERSION } }),
    ]);
  });

  it('shows the refusal of a tick from the creator of the draft', async () => {
    const message = 'You created this indicator, so a different team member must do the QA check';
    const api = createFakeApiClient({
      [`PUT ${SECTION}`]: refused(400, {
        error: 'validation_failed',
        fieldErrors: { qaConfirmed: message },
      }),
    });

    await expect(save(api, { qaConfirmed: 'yes' })).resolves.toMatchObject({
      values: { qaConfirmed: 'yes' },
      fieldErrors: { qaConfirmed: message },
    });
  });
});
