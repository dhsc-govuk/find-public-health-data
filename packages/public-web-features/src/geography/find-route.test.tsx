// @vitest-environment jsdom
import { DEFAULT_AREA_SEARCH_RESULTS } from '@fphd/public-api-features/contract';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import FindGeographyRoute, { clientLoader } from './find-route.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps live matches on failure and recovers with server totals at the cap', async () => {
  const area = { code: 'E06000052', name: 'Cornwall' };
  const response = (count: number) =>
    Response.json({ groups: [{ name: 'Local authorities', areas: Array(count).fill(area) }] });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(1))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(response(DEFAULT_AREA_SEARCH_RESULTS));
  vi.stubGlobal('fetch', fetch);
  const serverLoader = vi.fn().mockResolvedValue({
    query: 'a',
    groups: [{ name: 'Upper-tier local authorities', areas: [area], total: 234 }],
    result: null,
  });
  const router = createMemoryRouter(
    [
      {
        id: 'find',
        path: '/geography',
        Component: FindGeographyRoute,
        loader: (args) => clientLoader({ ...args, serverLoader }),
      },
    ],
    {
      initialEntries: ['/geography'],
      hydrationData: { loaderData: { find: { query: '', groups: [], result: null } } },
    },
  );
  render(<RouterProvider router={router} />);
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'Cornwall' } });
  expect(await screen.findByText('2 geographies found')).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith('/geographies?q=Cornwall', expect.anything());
  expect(serverLoader).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: 'Cornwalls' } });
  expect((await screen.findByRole('alert')).textContent).toContain('Try again');
  expect(screen.getByLabelText('Postcode')).toBeTruthy();
  expect(screen.getAllByText('Cornwall')).toHaveLength(2);
  fireEvent.change(input, { target: { value: 'a' } });
  expect(await screen.findByText('234 geographies found')).toBeTruthy();
  expect(serverLoader).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('drops a name search that fails after the box is cleared', async () => {
  let fail: (response: Response) => void = () => {};
  const fetch = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        fail = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetch);
  const router = createMemoryRouter(
    [
      {
        id: 'find',
        path: '/geography',
        Component: FindGeographyRoute,
        ErrorBoundary: () => <p>Search failed</p>,
        loader: (args) => clientLoader({ ...args, serverLoader: vi.fn() }),
      },
    ],
    {
      initialEntries: ['/geography'],
      hydrationData: { loaderData: { find: { query: '', groups: [], result: null } } },
    },
  );
  render(<RouterProvider router={router} />);
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'Cornwall' } });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  fireEvent.change(input, { target: { value: '' } });
  fail(new Response(null, { status: 500 }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByText('Search failed')).toBeNull();
  expect(screen.getByRole('searchbox')).toBeTruthy();
});
