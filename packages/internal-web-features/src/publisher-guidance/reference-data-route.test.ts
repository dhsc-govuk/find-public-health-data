import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient, type FakeApiClient } from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { loader } from './reference-data-route.ts';

function load(list: string, api: FakeApiClient) {
  const context = new RouterContextProvider();
  context.set(apiContext, api);

  return loader({
    context,
    params: { list },
    request: new Request(`https://internal.test/publish/guidance/reference-data/${list}`),
  } as never);
}

describe('reference data download', () => {
  it('downloads the list named as a CSV file of that name', async () => {
    const api = createFakeApiClient({
      'GET /api/internal/data-table-reference/value-notes': [['Value suppressed']],
    });

    const response = await load('value-notes', api);

    expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="value-notes.csv"',
    );
    // Decoding the body as text drops the byte order mark, so the bytes show it is sent.
    const body = Buffer.from(await response.arrayBuffer());
    expect(body.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(body.subarray(3).toString('utf-8')).toBe('value_note\r\nValue suppressed\r\n');
  });

  it('answers not found for a list there is none of, without asking the API', async () => {
    const api = createFakeApiClient();

    await expect(load('teams', api)).rejects.toSatisfy(
      (thrown) => thrown instanceof Response && thrown.status === 404,
    );
    expect(api.calls).toEqual([]);
  });
});
