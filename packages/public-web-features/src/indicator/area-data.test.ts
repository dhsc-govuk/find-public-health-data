import { createFakeApiClient } from '@fphd/web-server/testing';
import { expect, it } from 'vitest';

import { loadAreaData } from './area-data.ts';
import { v0DataStubs } from './v0-data.testing.ts';
import { observation } from './view.testing.ts';

const hartlepool = { areaCode: 'E06000001', areaName: 'Hartlepool', observations: [observation()] };
const darlington = { areaCode: 'E06000005', areaName: 'Darlington', observations: [] };

it('asks v0 for the accepted codes, keeping an area with no data in the order given', async () => {
  const client = createFakeApiClient(
    v0DataStubs({
      108: (codes) => [hartlepool, darlington].filter(({ areaCode }) => codes.includes(areaCode)),
    }),
  );

  await expect(
    loadAreaData(client, 108, ['E06000005', 'U43072\r\n', 'E06000001']),
  ).resolves.toEqual([darlington, hartlepool]);
  expect(client.calls.map(({ path }) => path)).toEqual([
    '/v0/data?indicator=108&area=E06000005,E06000001',
    '/v0/areas?area=E06000005',
  ]);
});

it('reads the text of a value note from the indicator', async () => {
  const noted = {
    ...hartlepool,
    observations: [{ ...observation(), notes: [{ text: 'Value is provisional', category: 'p' }] }],
  };
  const client = createFakeApiClient(v0DataStubs({ 108: () => [noted] }));

  const [area] = await loadAreaData(client, 108, ['E06000001']);

  expect(area?.observations[0]?.notes).toEqual([{ text: 'Value is provisional', category: 'p' }]);
});

it('asks for nothing when the API would accept none of the codes', async () => {
  const client = createFakeApiClient();

  await expect(loadAreaData(client, 108, ['U43072\r\n'])).resolves.toEqual([]);
  expect(client.calls).toEqual([]);
});
