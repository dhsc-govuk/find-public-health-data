import { apiContext } from '@fphd/web-server/api-context';
import { createFakeApiClient, fails } from '@fphd/web-server/testing';
import { type LoaderFunctionArgs, RouterContextProvider } from 'react-router';
import { expect, it } from 'vitest';
import { loader } from './compare-areas-route.ts';
import { v0AreaDetailStubs, v0Stubs } from './v0.testing.ts';

it.each(['parents', 'neighbours'])(
  'keeps the successful response when %s fail',
  async (failure) => {
    const neighbours = [{ code: 'E06000001', neighbours: ['E06000006'] }];
    const parent = { code: 'E12000001', name: 'North East' };
    const api = createFakeApiClient({
      ...v0Stubs(
        {},
        {
          108: [
            {
              displayGroup: 'Local authorities',
              areas: [{ code: 'E06000001', name: 'Hartlepool', parent }],
            },
          ],
        },
      ),
      ...(failure === 'parents'
        ? { 'GET /v0/areas': fails(new Response(null, { status: 503 })) }
        : {}),
      ...(failure === 'neighbours'
        ? { 'GET /v0/areas/E06000001': fails(new Response(null, { status: 503 })) }
        : v0AreaDetailStubs({ E06000001: ['E06000006'] })),
    });
    const context = new RouterContextProvider();
    context.set(apiContext, api);
    const response = await loader({
      context,
      params: {},
      request: new Request(
        'http://localhost/compare-areas?indicator=108&displayGroup=Local+authorities&parents=1&areaCode=E06000001',
      ),
    } as unknown as LoaderFunctionArgs);
    expect(await response.json()).toEqual({
      parents: failure === 'parents' ? null : [{ code: 'E06000001', parent }],
      neighbours: failure === 'neighbours' ? null : neighbours,
    });
  },
);
