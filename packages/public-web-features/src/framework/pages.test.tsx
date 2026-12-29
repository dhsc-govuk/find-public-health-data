// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it } from 'vitest';
import { framework, frameworkApi, frameworkArgs, frameworkPath } from './fixtures.testing.ts';
import { loadFrameworkPage } from './loader.ts';
import { FrameworkPage, FrameworksPage } from './pages.tsx';

afterEach(cleanup);

it('filters framework cards by title and description with the framework empty state', () => {
  render(
    <MemoryRouter>
      <FrameworksPage frameworks={[framework]} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Frameworks and programmes');
  expect(screen.getByRole('link', { name: framework.title }).getAttribute('href')).toBe(
    frameworkPath,
  );
  const input = screen.getByRole('searchbox', { name: 'Search for frameworks and programmes' });
  fireEvent.change(input, { target: { value: 'about' } });
  expect(screen.getByRole('link', { name: framework.title })).toBeTruthy();
  fireEvent.change(input, { target: { value: 'absent' } });
  expect(screen.getByText('No frameworks or programmes match your search.')).toBeTruthy();
});

it('renders framework breadcrumbs, paragraphs, tabs and empty states without subtopic controls', async () => {
  const data = await loadFrameworkPage(frameworkArgs(frameworkApi()));
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: '*', element: <FrameworkPage {...data} /> }], {
        initialEntries: [frameworkPath],
      })}
    />,
  );
  expect(await screen.findByText('Another paragraph.')).toBeTruthy();
  const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
  expect(
    within(breadcrumb)
      .getByRole('link', { name: 'Frameworks and programmes' })
      .getAttribute('href'),
  ).toBe('/frameworks-and-programmes');
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(framework.title);
  for (const name of ['Overview', 'Data', 'Area summaries', 'More information'])
    expect(screen.getByRole('tab', { name })).toBeTruthy();
  expect(screen.queryByText('Subtopics and types')).toBeNull();
  expect(screen.queryByRole('option', { name: 'Subtopic (A to Z)' })).toBeNull();
  expect(
    screen.getByText('No indicators in this framework have data for statistical regions.'),
  ).toBeTruthy();
});

it('keeps data links and forms on the framework path', async () => {
  const data = await loadFrameworkPage(frameworkArgs(frameworkApi(true)));
  const { container } = render(
    <RouterProvider
      router={createMemoryRouter([{ path: '*', element: <FrameworkPage {...data} /> }], {
        initialEntries: [`${frameworkPath}?tab-topic=data`],
      })}
    />,
  );
  await screen.findByRole('heading', { level: 1 });
  const links = [...container.querySelectorAll('a[href]')].map(
    (link) => link.getAttribute('href') ?? '',
  );
  expect(links.some((href) => href.startsWith(`${frameworkPath}/table.csv?`))).toBe(true);
  expect(links.some((href) => href.startsWith('/topics/'))).toBe(false);
  expect(
    links.some((href) =>
      new URL(href, 'http://local').pathname.includes(framework.classificationSlug),
    ),
  ).toBe(false);
  for (const form of container.querySelectorAll('form[action]'))
    expect(form.getAttribute('action')).toContain(frameworkPath);
});
