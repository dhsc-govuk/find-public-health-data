import { apiRolesOf, TEAM_IDS } from '@fphd/auth';
import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient } from '@fphd/web-server/testing';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it } from 'vitest';

import { signedInContext } from '../session.testing.ts';
import { indicatorDetail } from '../testing.ts';
import { chooseDataTableUpdate, loadDataTableUpdate } from './update-loader.ts';

const ID = '00000000-0000-7000-8000-000000000001';
const PAGE = `https://internal.test/publish/indicators/${ID}/data-table/update`;

async function load(detail: Parameters<typeof indicatorDetail>[0], query = '') {
  const context = await signedInContext(apiRolesOf(['data-publisher']), [TEAM_IDS.teamA]);
  context.set(
    apiContext,
    createFakeApiClient({
      [`GET /api/internal/indicators/${ID}`]: indicatorDetail({ id: ID, ...detail }),
    }),
  );
  return loadDataTableUpdate({
    context,
    params: { id: ID },
    request: new Request(`${PAGE}${query}`),
  } as never).catch((thrown: unknown) => thrown);
}

function choose(...entries: [string, string][]) {
  const body = new FormData();
  for (const [name, value] of entries) body.append(name, value);
  return chooseDataTableUpdate({
    context: new RouterContextProvider(),
    params: { id: ID },
    request: new Request(PAGE, { method: 'POST', body }),
  } as never);
}

function locationOf(outcome: unknown) {
  expect(outcome).toBeInstanceOf(Response);
  return (outcome as Response).headers.get('location');
}

const LIVE = { indicatorStatus: 'live', publishedSlug: 'life-expectancy-at-birth' } as const;

describe('loadDataTableUpdate', () => {
  it('opens for an update, with the kinds in its address chosen', async () => {
    expect(await load(LIVE, '?updateKinds=add')).toEqual({
      id: ID,
      values: { dataTableUpdate: 'part', updateKind: ['add'] },
    });
  });

  it('sends a new indicator to the upload page, as it has no data to update', async () => {
    expect(locationOf(await load({}))).toBe(`/publish/indicators/${ID}/data-table`);
  });

  it('is not found for a live indicator with no draft', async () => {
    expect(await load({ ...LIVE, draftStatus: null })).toMatchObject({ status: 404 });
  });
});

describe('chooseDataTableUpdate', () => {
  it('goes on to the upload page with the kinds chosen', async () => {
    const outcome = await choose(
      ['dataTableUpdate', 'part'],
      ['updateKind', 'add'],
      ['updateKind', 'correct'],
    );

    expect(locationOf(outcome)).toBe(
      `/publish/indicators/${ID}/data-table?updateKinds=add.correct`,
    );
  });

  it('answers the form with its error when nothing is chosen', async () => {
    expect(await choose()).toMatchObject({
      fieldErrors: { dataTableUpdate: 'Select what data table update you need to make' },
    });
  });
});
