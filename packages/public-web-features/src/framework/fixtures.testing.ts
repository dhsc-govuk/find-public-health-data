import { apiContext } from '@fphd/web-server/api-context';
import {
  createFakeApiClient,
  type FakeApiClient,
  type FakeApiStubs,
} from '@fphd/web-server/testing';
import { type LoaderFunctionArgs, RouterContextProvider } from 'react-router';
import { indicatorDetail, observation } from '../indicator/view.testing.ts';

export const framework = {
  slug: 'public-health-outcomes',
  classificationSlug: 'framework-public-health-outcomes-framework',
  title: 'Example framework',
  description: 'About the framework.\n\nAnother paragraph.',
};
export const frameworkPath = `/frameworks-and-programmes/${framework.slug}`;
const trendSummary = {
  total: 0,
  better: 0,
  worse: 0,
  unchanged: 0,
  increasing: 0,
  decreasing: 0,
  unavailable: 0,
};

export function frameworkApi(indicators = false, overrides: FakeApiStubs = {}) {
  return createFakeApiClient({
    'GET /api/frameworks': [framework],
    [`GET /api/frameworks/${framework.slug}`]: framework,
    [`GET /api/frameworks/${framework.slug}/trends`]: {
      ...trendSummary,
      total: indicators ? 1 : 0,
      unavailable: indicators ? 1 : 0,
    },
    'GET /api/areas/display-groups': ['Statistical regions'],
    'GET /api/areas': [],
    'GET /api/indicators/facets': {
      topics: [],
      classifications: [],
      sources: [],
      valueTypes: [],
      yearTypes: [],
    },
    'GET /api/indicators/search': {
      total: indicators ? 1 : 0,
      limit: 200,
      indicators: indicators
        ? [
            {
              shortId: 1,
              slug: 'example-indicator',
              name: 'Example indicator',
              topics: [],
              classifications: [],
              latestPeriod: null,
              yearType: null,
              dataUpdatedAt: null,
            },
          ]
        : [],
    },
    'GET /api/indicator-data': indicators
      ? [
          {
            detail: indicatorDetail(1, { name: 'Example indicator', slug: 'example-indicator' }),
            areaData: [
              { areaCode: 'E92000001', areaName: 'England', observations: [observation(10)] },
            ],
          },
        ]
      : [],
    ...overrides,
  });
}

export function frameworkArgs(
  api: FakeApiClient,
  query = '',
  slug = framework.slug,
): LoaderFunctionArgs {
  const context = new RouterContextProvider();
  context.set(apiContext, api);
  return {
    context,
    params: { slug },
    request: new Request(`http://local${frameworkPath}${query}`),
  } as unknown as LoaderFunctionArgs;
}
