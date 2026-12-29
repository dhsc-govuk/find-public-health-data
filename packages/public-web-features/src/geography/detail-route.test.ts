// @vitest-environment jsdom
import type { ShouldRevalidateFunctionArgs } from 'react-router';
import { expect, it } from 'vitest';
import { shouldRevalidate } from './detail-route.tsx';

it.each([
  ['tab-geography=data', false],
  ['columns-topic=value&columns-topic=trend', false],
  ['t=diabetes&t=another', true],
  ['fromYear=2020', true],
  ['sort=trend-better', true],
  ['tier=lower', true],
  ['page=2', true],
] as const)('revalidation for %s', (query, expected) => {
  const currentUrl = new URL('http://localhost/geography/E06000052?t=diabetes');
  const nextUrl = new URL(currentUrl);
  nextUrl.search = query.startsWith('t=') ? query : `t=diabetes&${query}`;
  expect(shouldRevalidate({ currentUrl, nextUrl } as ShouldRevalidateFunctionArgs)).toBe(expected);
});
