// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { framework, frameworkApi, frameworkArgs } from './fixtures.testing.ts';
import { loader } from './table-csv-route.ts';

it('downloads framework data without the Subtopic column', async () => {
  const api = frameworkApi(true);
  const response = await loader(frameworkArgs(api, '?columns-topic=value'));
  const csv = await response.text();
  expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
  expect(response.headers.get('Content-Disposition')).toContain('public-health-outcomes-data.csv');
  expect(csv).toContain('Example indicator');
  expect(csv.split(/\r?\n/)[0]).toBe('Indicator,Unit,England calculated value');
  expect(csv).not.toContain('Subtopic');
  for (const { path } of api.calls.filter(
    ({ path }) =>
      path.startsWith('/api/indicators/search') || path.startsWith('/api/indicators/facets'),
  )) {
    expect(new URL(path, 'http://api').searchParams.getAll('fw')).toEqual([
      framework.classificationSlug,
    ]);
  }
});
