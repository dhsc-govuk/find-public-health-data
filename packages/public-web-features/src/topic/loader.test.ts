import { apiContext } from '@fphd/web-server/api-context';
import {
  createFakeApiClient,
  type FakeApiCall,
  type FakeApiClient,
  type FakeApiStub,
  type FakeApiStubs,
  fails,
} from '@fphd/web-server/testing';
import type { LoaderFunctionArgs } from 'react-router';
import { RouterContextProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { indicatorDetail, observation } from '../indicator/view.testing.ts';
import { loadTopic, loadTopicPage, loadTopics } from './loader.ts';

function loaderArgs(
  api: FakeApiClient,
  params: Record<string, string> = {},
  query = '',
): LoaderFunctionArgs {
  const context = new RouterContextProvider();
  context.set(apiContext, api);

  return {
    context,
    params,
    request: new Request(`http://localhost/topics${query}`),
  } as unknown as LoaderFunctionArgs;
}

describe('loadTopics', () => {
  it('asks the api for the topic list and returns what the contract schema yields', async () => {
    const topics = [
      {
        slug: 'a-topic',
        title: 'A Topic',
        description: 'All about a topic.',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-02T00:00:00.000Z',
      },
    ];
    const api = createFakeApiClient({ 'GET /api/topics': topics });

    const result = await loadTopics(loaderArgs(api));

    expect(result).toEqual(topics);
  });

  it("describes each topic by its overview summary's first paragraph, as plain text", async () => {
    const api = createFakeApiClient({
      'GET /api/topics': [
        {
          slug: 'a-topic',
          title: 'A Topic',
          description: 'All about [a topic](https://www.gov.uk/a-topic).\n\nMore about it.',
          createdAt: '2024-01-01T00:00:00.000Z',
          updatedAt: '2024-01-02T00:00:00.000Z',
        },
      ],
    });

    const [topic] = await loadTopics(loaderArgs(api));

    expect(topic?.description).toBe('All about a topic.');
  });

  it('propagates the failure the client raises rather than returning a partial page', async () => {
    const api = createFakeApiClient({
      'GET /api/topics': fails(new Response('Bad Gateway', { status: 502 })),
    });

    await expect(loadTopics(loaderArgs(api))).rejects.toBeInstanceOf(Response);
  });
});

interface ListedIndicator {
  shortId: number;
  name: string;
  slug: string;
}

function query(call: FakeApiCall) {
  return new URL(call.path, 'http://api').searchParams;
}

/** An indicator as the data endpoint answers it, with no areas. */
function tableData(shortId: number) {
  return {
    detail: indicatorDetail(shortId, { name: 'Indicator', slug: 'indicator' }),
    areaData: [],
  };
}

/**
 * Answers to a topic page's reads for the topic at `slug`, whose search finds `indicators` and
 * which highlights `highlightedShortIds`.
 */
function topicStubs(
  indicators: ListedIndicator[] = [],
  highlightedShortIds: number[] = [],
  slug = 'topic-a',
): FakeApiStubs {
  const topicPath = `/api/topics/${encodeURIComponent(slug)}`;

  return {
    [`GET ${topicPath}`]: {
      slug,
      title: 'Topic A',
      description: 'About topic A',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      highlightedShortIds,
      content: {
        officialStatistics: null,
        reports: null,
        regionalAndLocal: '- [Explorer](https://example.com/explorer)',
        otherInformation: null,
      },
    },
    [`GET ${topicPath}/trends`]: {
      total: indicators.length,
      better: 0,
      worse: 0,
      unchanged: 0,
      increasing: 0,
      decreasing: 0,
      unavailable: indicators.length,
    },
    'GET /api/areas/display-groups': [],
    'GET /api/areas': [],
    'GET /api/indicators/facets': {
      topics: [],
      classifications: [],
      sources: [],
      valueTypes: [],
      yearTypes: [],
    },
    'GET /api/indicators/search': (call) => {
      const params = query(call);
      const page = Number(params.get('page') ?? '1');
      const limit = params.has('page') ? Number(params.get('limit') ?? '10') : 200;
      return {
        total: indicators.length,
        limit,
        ...(params.has('page') ? { page } : {}),
        indicators: indicators.slice((page - 1) * limit, page * limit).map((indicator) => ({
          ...indicator,
          topics: [],
          classifications: [],
          latestPeriod: null,
          yearType: null,
          dataUpdatedAt: null,
        })),
      };
    },
    'GET /api/indicator-data': (call) => query(call).getAll('indicator').map(Number).map(tableData),
  };
}

/** A client that answers a topic page's reads, as `topicStubs` describes them. */
function topicApi(...stubs: Parameters<typeof topicStubs>) {
  return createFakeApiClient(topicStubs(...stubs));
}

function paths(api: FakeApiClient) {
  return api.calls.map(({ path }) => path);
}

/** A client that answers the topic's reads, and finds the topic at `segment` too. */
function topicApiAt(segment: string) {
  const stubs = topicStubs();
  return createFakeApiClient({
    ...stubs,
    [`GET /api/topics/${segment}`]: stubs['GET /api/topics/topic-a'] as FakeApiStub,
  });
}

describe('a topic addressed by a case variant or an earlier slug', () => {
  async function redirected(segment: string, query = '') {
    const result = await loadTopicPage(loaderArgs(topicApiAt(segment), { slug: segment }, query))
      // The redirect is thrown, so the loader's rejection is the answer under test.
      .catch((error: unknown) => error);
    if (!(result instanceof Response)) throw new Error('Expected a redirect');
    return { status: result.status, location: result.headers.get('Location') };
  }

  it('moves a case variant permanently to the topic page, keeping the query', async () => {
    expect(await redirected('Topic-A', '?tab-topic=data&_routes=routes%2Ftopic')).toEqual({
      status: 301,
      location: '/topics/topic-a?tab-topic=data',
    });
  });

  it('moves an earlier slug temporarily, since the topic could be renamed back', async () => {
    expect(await redirected('topic-before')).toEqual({ status: 302, location: '/topics/topic-a' });
  });

  it('searches the topic by its own slug, as the table download does at an old address', async () => {
    const api = topicApiAt('topic-before');

    await loadTopic(loaderArgs(api, { slug: 'topic-before' }, '?tab-topic=data'));

    const searched = api.calls.filter(({ path }) => path.startsWith('/api/indicators/search'));
    expect(searched.length).toBeGreaterThan(0);
    expect(searched.map((call) => query(call).get('t'))).toEqual(searched.map(() => 'topic-a'));
  });
});

describe('loadTopic', () => {
  it('identifies streamed filter results by the page URL rather than its data transport', async () => {
    const args = loaderArgs(topicApi(), { slug: 'topic-a' });
    args.request = new Request('http://localhost/topics/topic-a.data?tab-topic=areas');
    const { content } = await loadTopic(args);
    expect(content?.dataKey).toBe('/topics/topic-a?sort=subtopic-asc');
  });

  it('uses the area summary catalogue for its picker without loading unrelated previews', async () => {
    const area = { code: 'E54000040', name: 'Bath and North East Somerset' };
    const groups = [{ displayGroup: 'Integrated care boards', areas: [area] }];
    const api = createFakeApiClient({
      ...topicStubs(),
      'GET /api/areas/display-groups': ['Integrated care boards'],
      'GET /api/areas': (call) => {
        expect(call.path).not.toContain('limit=101');
        return groups;
      },
      'GET /api/areas/lookup': [
        { ...area, areaType: 'Integrated care boards', displayGroup: 'Integrated care boards' },
      ],
    });
    const { content } = await loadTopic(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=areas&geo=Integrated+care+boards'),
    );
    expect(content?.search.geographyOptions.previews).toEqual([
      { name: 'Integrated care boards', areas: [area] },
    ]);
  });

  it('defers the overview and tables on client navigations', async () => {
    const api = topicApi([{ shortId: 1, name: 'Indicator', slug: 'indicator' }]);
    const gate = Promise.withResolvers<void>();
    const delayed: FakeApiClient = {
      ...api,
      get: async (path, schema) => {
        if (path.endsWith('/trends') || path.startsWith('/api/indicator-data?')) await gate.promise;
        return api.get(path, schema);
      },
    };
    const args = loaderArgs(delayed, { slug: 'topic-a' });
    args.request = new Request('http://localhost/topics/topic-a.data?_routes=shell');
    const page = await loadTopicPage(args);
    try {
      expect(page.topic.title).toBe('Topic A');
      expect(page.overview).toBeInstanceOf(Promise);
      expect(page.content).toBeInstanceOf(Promise);
      expect(page.areas).toBeInstanceOf(Promise);
      expect(paths(api).some((path) => path.endsWith('/trends'))).toBe(false);
    } finally {
      gate.resolve();
    }
    const [overview, content, areas] = await Promise.all([page.overview, page.content, page.areas]);
    expect(overview?.highlights).toHaveLength(1);
    expect(content?.search.searchResult.total).toBe(1);
    expect(areas?.search.searchResult.total).toBe(1);
  });

  it.each(['tab-topic=data&sort=name-desc', 'q=indicator&sort=name-desc'])(
    'returns a choice made on the page whole, so the next one builds on it: %s',
    async (search) => {
      const args = loaderArgs(topicApi([{ shortId: 1, name: 'Indicator', slug: 'indicator' }]), {
        slug: 'topic-a',
      });
      args.request = new Request(`http://localhost/topics/topic-a.data?${search}`);
      const page = await loadTopicPage(args);
      expect(page.overview).toMatchObject({ highlights: expect.any(Array) });
      expect(page.content).toMatchObject({ listing: { sort: 'name-desc' } });
      expect(page.areas).toMatchObject({ search: { searchResult: { total: 1 } } });
    },
  );

  it('settles every section for a document request without a rendering parameter', async () => {
    const page = await loadTopicPage(loaderArgs(topicApi(), { slug: 'topic-a' }));
    expect(page.overview).not.toBeInstanceOf(Promise);
    expect(page.content).not.toBeInstanceOf(Promise);
    expect(page.areas).not.toBeInstanceOf(Promise);
  });

  it('waits for slow document sections beyond the rendering deadline', async () => {
    vi.useFakeTimers();
    const api = topicApi();
    const delayed: FakeApiClient = {
      ...api,
      get: async (path, schema) => {
        if (path.endsWith('/trends')) await new Promise((resolve) => setTimeout(resolve, 7_000));
        return api.get(path, schema);
      },
    };
    const ready = vi.fn();
    try {
      const pending = loadTopicPage(loaderArgs(delayed, { slug: 'topic-a' })).then(ready);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(ready).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      await pending;
      expect(ready).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['data', 'areas'])(
    'keeps the active %s tab when normalising filter inputs',
    async (tab) => {
      const result = await loadTopicPage(
        loaderArgs(topicApi(), { slug: 'topic-a' }, `?tab-topic=${tab}&source-add=`),
      ).catch((error: unknown) => error);
      if (!(result instanceof Response)) throw new Error('Expected a filter redirect');
      expect(result.status).toBe(302);
      expect(
        new URL(result.headers.get('Location') ?? '', 'http://localhost').searchParams.get(
          'tab-topic',
        ),
      ).toBe(tab);
    },
  );

  it('keeps the area-summary geography when normalising a filter form', async () => {
    const api = createFakeApiClient({
      ...topicStubs(),
      'GET /api/areas/display-groups': ['Local authorities', 'NHS regions'],
    });
    const result = await loadTopicPage(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=areas&geo=Local+authorities&source-add='),
    ).catch((error: unknown) => error);
    if (!(result instanceof Response)) throw new Error('Expected a filter redirect');
    expect(
      new URL(result.headers.get('Location') ?? '', 'http://localhost').searchParams.getAll('geo'),
    ).toEqual(['Local authorities']);
  });

  it.each(['overview', 'data', 'areas', 'publications'])(
    'starts every page section once when opening %s',
    async (tab) => {
      const indicators = Array.from({ length: 8 }, (_, index) => ({
        shortId: index + 1,
        name: `Indicator ${index + 1}`,
        slug: `indicator-${index + 1}`,
      }));
      const api = topicApi(indicators);
      const page = await loadTopicPage(loaderArgs(api, { slug: 'topic-a' }, `?tab-topic=${tab}`));
      const [overview, content, areas] = await Promise.all([
        page.overview,
        page.content,
        page.areas,
      ]);
      expect(overview?.highlights).toHaveLength(4);
      expect(overview).not.toHaveProperty('selected');
      expect(content?.search.searchResult.total).toBe(8);
      expect(areas?.search.searchResult.total).toBe(8);

      expect(content?.data).not.toHaveProperty('selected');
      expect(content?.listing).not.toHaveProperty('indicators');
      expect(areas?.listing).not.toHaveProperty('indicators');
      expect(content?.search.searchResult.indicators).toEqual([]);
      expect(areas?.search.searchResult.indicators).toEqual([]);
      expect(areas?.data).not.toHaveProperty('selected');
      expect(paths(api).filter((path) => path === '/api/topics/topic-a')).toHaveLength(1);
      expect(
        paths(api).filter((path) => /^\/api\/indicators\/\d+(?:\/data\?)?$/.test(path)),
      ).toHaveLength(0);
      expect(paths(api).filter((path) => path.startsWith('/api/indicator-data?'))).toHaveLength(2);
    },
  );
  it("renders the topic's overview summary and page content as Markdown, a field with none as null", async () => {
    const page = await loadTopicPage(loaderArgs(topicApi(), { slug: 'topic-a' }));

    expect(page.pageContent.summary?.markdownHtml).toBe('<p class="govuk-body">About topic A</p>');
    expect(page.pageContent.regionalAndLocal?.markdownHtml).toContain(
      '<a href="https://example.com/explorer" class="govuk-link">Explorer</a>',
    );
    expect(page.pageContent.officialStatistics).toBeNull();
  });

  it.each(['?tab-topic=publications', '?tab-topic=invalid'])(
    'loads only the topic content for %s',
    async (query) => {
      const api = topicApi();
      const result = await loadTopic(loaderArgs(api, { slug: 'topic-a' }, query));
      expect(result.content).toBeNull();
      expect(paths(api)).toEqual(['/api/topics/topic-a']);
    },
  );

  it('loads the overview count and highlighted indicators from the topic API', async () => {
    const api = topicApi([
      { shortId: 241, name: 'Diabetes prevalence', slug: 'diabetes-prevalence' },
    ]);
    const result = await loadTopic(loaderArgs(api, { slug: 'topic-a' }));
    expect(result.overview?.trends.total).toBe(1);
    expect(result.overview?.selected.map(({ detail }) => detail.shortId)).toEqual([241]);
    expect(paths(api)).toContain('/api/topics/topic-a/trends');
  });

  it('requests bounded sparkline history for highlights and preserves eight periods and null gaps', async () => {
    const series = Array.from({ length: 10 }, (_, index) => ({
      ...observation(),
      fromDate: `${2015 + index}-01-01`,
      toDate: `${2015 + index}-12-31`,
      value: index === 7 ? null : index,
    }));
    const api = createFakeApiClient({
      ...topicStubs([{ shortId: 241, name: 'Indicator', slug: 'indicator' }]),
      'GET /api/indicator-data': [
        {
          detail: indicatorDetail(241),
          areaData: [{ areaCode: 'E92000001', areaName: 'England', observations: series }],
        },
      ],
    });
    const result = await loadTopic(loaderArgs(api, { slug: 'topic-a' }));
    expect(paths(api)).toContain(
      '/api/indicator-data?indicator=241&areaCode=E92000001&observationHistory=lastEightPeriodsPerSeries',
    );
    expect(result.overview?.selected[0]?.areaData[0]?.observations).toEqual(series.slice(-8));
  });

  it('shows every highlighted indicator in order, and no others, however many there are', async () => {
    const highlights = [93995, 92026, 108, 241, 30309];
    const api = topicApi(
      [
        { shortId: 241, name: 'Diabetes prevalence', slug: 'diabetes-prevalence' },
        { shortId: 40501, name: 'Cancer mortality', slug: 'cancer-mortality' },
      ],
      highlights,
    );
    const result = await loadTopic(loaderArgs(api, { slug: 'topic-a' }));
    expect(result.overview?.selected.map(({ detail }) => detail.shortId)).toEqual(highlights);
    expect(paths(api).filter((path) => /^\/api\/indicators\/\d+$/.test(path))).toEqual([]);
  });

  it('requests the topic by slug', async () => {
    const api = topicApi();

    await loadTopic(loaderArgs(api, { slug: 'topic-a' }));

    expect(paths(api)).toContain('/api/topics/topic-a');
  });

  it.each([['../internal'], ['../../health']])(
    'escapes a slug of %s so it cannot traverse onto another api route',
    async (slug) => {
      const api = topicApi([], [], slug);

      await loadTopic(loaderArgs(api, { slug }));

      // The guarantee that matters: whatever the slug, the request stays under /api/topics/.
      expect(paths(api)[0]).toMatch(/^\/api\/topics\/[^/]+$/);
    },
  );

  it('keeps the route topic as the only topic filter even with a forged query selection', async () => {
    const api = topicApi();
    await loadTopic(loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=data&t=another-topic&is=999'));
    expect(paths(api)).toContain('/api/indicators/search?t=topic-a&sort=subtopic-asc');
    expect(paths(api)).not.toContain('/api/indicators/999');
  });

  it("keeps the search page's recently updated sort out of the topic Data tab", async () => {
    const api = topicApi();
    await loadTopic(loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=data&sort=recently-updated'));
    expect(paths(api)).toContain('/api/indicators/search?t=topic-a&sort=subtopic-asc');
  });

  it('loads the complete topic list even when an old link includes a page parameter', async () => {
    const indicators = Array.from({ length: 12 }, (_, index) => ({
      shortId: index + 1,
      name: `Indicator ${String(index + 1).padStart(2, '0')}`,
      slug: `indicator-${index + 1}`,
    }));
    const api = topicApi(indicators);
    const result = await loadTopic(loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=data&page=2'));
    expect(result.content?.listing.indicators.map(({ shortId }) => shortId)).toEqual(
      indicators.map(({ shortId }) => shortId),
    );
    expect(result.content?.data.selected.map(({ detail }) => detail.shortId)).toEqual(
      indicators.map(({ shortId }) => shortId),
    );
    expect(
      api.calls.some(
        (call) =>
          call.path.startsWith('/api/indicator-data?') &&
          query(call).getAll('indicator').includes('1'),
      ),
    ).toBe(true);
  });

  it.each(['data', 'areas'])(
    'loads every result beyond the first bounded API page for %s',
    async (tab) => {
      const indicators = Array.from({ length: 405 }, (_, i) => ({
        shortId: i + 1,
        name: `Indicator ${i + 1}`,
        slug: `indicator-${i + 1}`,
      }));
      const api = topicApi(indicators);
      const result = await loadTopic(
        loaderArgs(api, { slug: 'topic-a' }, `?tab-topic=${tab}&page=999`),
      );
      expect(result.content?.listing.indicators).toHaveLength(405);
      expect(result.content?.data.selected).toHaveLength(405);
      const pages = api.calls
        .filter(({ path }) => path.startsWith('/api/indicators/search?'))
        .map(query);
      expect(pages.map((p) => p.get('page'))).toEqual([null, '2', '3']);
      expect(pages.slice(1).every((p) => p.get('limit') === '200')).toBe(true);
    },
  );

  it('fails with a developer-facing error when the route supplies no slug', async () => {
    const api = createFakeApiClient();

    await expect(loadTopic(loaderArgs(api))).rejects.toThrow(/expects a slug param/);
    expect(api.calls).toEqual([]);
  });

  it('lets the client 404 through so the not-found boundary renders', async () => {
    const api = createFakeApiClient({
      'GET /api/topics/nope': fails(new Response('Not Found', { status: 404 })),
    });

    await expect(loadTopic(loaderArgs(api, { slug: 'nope' }))).rejects.toMatchObject({
      status: 404,
    });
  });
});

const rangePeriod = {
  fromDate: '2024-01-01',
  toDate: '2024-12-31',
  segment: '',
  min: 2,
  max: 50,
  p25: 10,
  p75: 40,
};
const rangeAreas = [
  {
    code: 'E12000001',
    name: 'North East',
    areaType: 'Regions (statistical)',
    displayGroup: 'Statistical regions',
  },
  {
    code: 'E12000007',
    name: 'London',
    areaType: 'Regions (statistical)',
    displayGroup: 'Statistical regions',
  },
  {
    code: 'E06000052',
    name: 'Cornwall',
    areaType: 'Unitary authorities',
    displayGroup: 'Local authorities',
  },
];
function rangeApi(overrides: FakeApiStubs = {}) {
  return createFakeApiClient({
    ...topicStubs(
      [1, 2].map((shortId) => ({
        shortId,
        name: `Indicator ${shortId}`,
        slug: `indicator-${shortId}`,
      })),
    ),
    'GET /api/areas/display-groups': ['Statistical regions', 'Local authorities'],
    'GET /api/areas/lookup': (call) =>
      rangeAreas.filter(({ code }) => query(call).getAll('areaCode').includes(code)),
    'GET /api/indicator-data': (call) =>
      query(call)
        .getAll('indicator')
        .map((id) => ({
          detail: indicatorDetail(Number(id)),
          areaData: query(call)
            .getAll('areaCode')
            .map((areaCode) => ({
              areaCode,
              areaName: rangeAreas.find(({ code }) => code === areaCode)?.name ?? 'England',
              observations: [observation(areaCode === 'E92000001' ? 20 : 10)],
            })),
        })),
    'GET /api/indicators/1/range': { periods: [rangePeriod] },
    'GET /api/indicators/2/range': { periods: [rangePeriod] },
    ...overrides,
  });
}

it('loads each listed indicator range once per chosen display level', async () => {
  const api = rangeApi();
  const { content } = await loadTopic(
    loaderArgs(
      api,
      { slug: 'topic-a' },
      '?tab-topic=data&ga=E12000001&ga=E12000007&ga=E12000001&ga=E06000052',
    ),
  );
  const rangePaths = paths(api).filter((path) => path.includes('/range?'));
  expect(rangePaths.toSorted()).toEqual(
    [1, 2].flatMap((id) => [
      `/api/indicators/${id}/range?displayGroup=Local%20authorities`,
      `/api/indicators/${id}/range?displayGroup=Statistical%20regions`,
    ]),
  );
  expect(content?.data.selected.map(({ ranges }) => ranges)).toEqual(
    [1, 2].map(() => ({
      'Statistical regions': [rangePeriod],
      'Local authorities': [rangePeriod],
    })),
  );
});

it.each([
  '?tab-topic=data',
  '?tab-topic=data&ga=E92000001',
  '?tab-topic=areas&ga=E12000001',
  '?tab-topic=overview&ga=E12000001',
])('does not request ranges for %s', async (query) => {
  const api = rangeApi();
  await loadTopic(loaderArgs(api, { slug: 'topic-a' }, query));
  expect(paths(api).filter((path) => path.includes('/range'))).toEqual([]);
});

describe('the overview for a chosen area', () => {
  function trendsApi(totals: Record<string, number>) {
    return rangeApi({
      'GET /api/topics/topic-a/trends': (call) => {
        const total = totals[query(call).get('areaCode') ?? 'E92000001'] ?? 0;
        return {
          total,
          better: total,
          worse: 0,
          unchanged: 0,
          increasing: 0,
          decreasing: 0,
          unavailable: 0,
        };
      },
    });
  }

  it('counts trends for the first area picked and shows its figures', async () => {
    const api = trendsApi({ E92000001: 5, E06000052: 2 });
    const page = await loadTopicPage(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=overview&ga=E06000052&ga=E12000001'),
    );
    const overview = await page.overview;
    expect(overview?.trends.total).toBe(2);
    expect(overview?.area).toEqual({ code: 'E06000052', name: 'Cornwall' });
    expect(overview?.search.gaCodes).toEqual(['E06000052']);
    expect(overview?.unavailableArea).toBeUndefined();
    expect(overview?.highlights.map(({ areaName }) => areaName)).toEqual(['Cornwall', 'Cornwall']);
    expect(paths(api).filter((path) => path.includes('/trends'))).toEqual([
      '/api/topics/topic-a/trends?areaCode=E06000052',
    ]);
  });

  it('marks the chosen area as having no data without asking for England', async () => {
    const api = trendsApi({ E92000001: 5 });
    const page = await loadTopicPage(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=overview&ga=E12000001'),
    );
    const overview = await page.overview;
    expect(overview?.trends.total).toBe(0);
    expect(overview?.area).toBeUndefined();
    expect(overview?.unavailableArea).toBe('North East');
    expect(overview?.highlights.map(({ areaName }) => areaName)).toEqual([
      'North East',
      'North East',
    ]);
    expect(paths(api).filter((path) => path.includes('/trends'))).toEqual([
      '/api/topics/topic-a/trends?areaCode=E12000001',
    ]);
  });

  it('marks the chosen area as having no data when the topic has no indicators', async () => {
    const api = trendsApi({});
    const page = await loadTopicPage(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=overview&ga=E12000001'),
    );
    const overview = await page.overview;
    expect(overview?.trends.total).toBe(0);
    expect(overview?.area).toBeUndefined();
    expect(overview?.unavailableArea).toBe('North East');
  });

  it('counts England when no known area is chosen', async () => {
    const api = trendsApi({ E92000001: 5 });
    const page = await loadTopicPage(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=overview&ga=E99999999'),
    );
    const overview = await page.overview;
    expect(overview?.trends.total).toBe(5);
    expect(overview?.area).toBeUndefined();
    expect(overview?.unavailableArea).toBeUndefined();
    expect(paths(api).filter((path) => path.includes('/trends'))).toEqual([
      '/api/topics/topic-a/trends',
    ]);
  });
});

it('treats an indicator the range endpoint does not know as having no range', async () => {
  const api = rangeApi({
    'GET /api/indicators/1/range': fails(new Response('Not Found', { status: 404 })),
  });
  const { content } = await loadTopic(
    loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=data&ga=E12000001'),
  );
  expect(content?.data.selected[0]?.ranges).toEqual({ 'Statistical regions': [] });
  expect(content?.data.selected[1]?.ranges).toEqual({ 'Statistical regions': [rangePeriod] });
  expect(content?.data.selected[0]?.areaData.length).toBe(2);
});

it('lets any other range failure fail the table', async () => {
  const api = rangeApi({ 'GET /api/indicators/1/range': fails(new Error('Connection failed')) });
  await expect(
    loadTopic(loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=data&ga=E12000001')),
  ).rejects.toThrow('Connection failed');
});

it('carries the loaded range through the streamed compact table payload', async () => {
  const api = rangeApi();
  const page = await loadTopicPage(
    loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=data&ga=E12000001'),
  );
  const [content] = await Promise.all([page.content, page.overview, page.areas]);
  expect(content?.table.rows[0]?.england).toEqual({
    value: 20,
    count: 2000,
    min: 2,
    max: 50,
    p25: 10,
    p75: 40,
  });
  expect(paths(api).filter((path) => path.includes('/range?'))).toHaveLength(2);
});

it.each([
  ['trend-desc', ['Indicator 2', 'Indicator 1']],
  ['name-asc', ['Indicator 1', 'Indicator 2']],
])('builds the data table in the order shown under %s', async (sort, expected) => {
  const years = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...observation(20 + index),
      fromDate: `${2020 + index}-01-01`,
      toDate: `${2020 + index}-12-31`,
    }));
  const api = createFakeApiClient({
    ...topicStubs(
      [1, 2].map((shortId) => ({
        shortId,
        name: `Indicator ${shortId}`,
        slug: `indicator-${shortId}`,
      })),
    ),
    'GET /api/indicator-data': (call) =>
      query(call)
        .getAll('indicator')
        .map((id) => ({
          detail: indicatorDetail(Number(id)),
          areaData: [
            {
              areaCode: 'E92000001',
              areaName: 'England',
              observations: years(id === '1' ? 1 : 5),
            },
          ],
        })),
  });
  const page = await loadTopicPage(
    loaderArgs(api, { slug: 'topic-a' }, `?tab-topic=data&sort=${sort}`),
  );
  const [content] = await Promise.all([page.content, page.overview, page.areas]);
  expect(content?.table.rows.map(({ name }) => name)).toEqual(expected);
});

describe('the geography type Area summaries opens on', () => {
  const indicator = { shortId: 1, name: 'Indicator', slug: 'indicator' };

  /**
   * A client for a topic whose one indicator has data for the `withData` types and matches no
   * search term. With `published` false the topic has no indicators at all.
   */
  function apiWithDataFor(
    withData: string[],
    published = true,
    areas: { code: string; name: string; displayGroup: string }[] = [],
  ) {
    return createFakeApiClient({
      ...topicStubs(),
      'GET /api/indicators/facets': {
        topics: published ? [{ slug: 'topic-a', title: 'Topic A' }] : [],
        classifications: [],
        sources: [],
        valueTypes: [],
        yearTypes: [],
      },
      'GET /api/areas/display-groups': [
        'Integrated care boards',
        'Local authorities',
        'NHS regions',
        'Statistical regions',
      ],
      'GET /api/areas/lookup': areas.map((area) => ({ ...area, areaType: area.displayGroup })),
      'GET /api/indicators/search': (call) => {
        const params = query(call);
        const found =
          !params.has('q') && withData.includes(params.get('displayGroup') ?? '')
            ? [indicator]
            : [];
        return {
          total: found.length,
          limit: params.has('page') ? Number(params.get('limit')) : 200,
          ...(params.has('page') ? { page: 1 } : {}),
          indicators: found.map((row) => ({
            ...row,
            topics: [],
            classifications: [],
            latestPeriod: null,
            yearType: null,
            dataUpdatedAt: null,
          })),
        };
      },
    });
  }

  /** The types counted by the extra searches, which are the only ones asking for one result. */
  function countedTypes(api: FakeApiClient) {
    return api.calls
      .filter(({ path }) => path.startsWith('/api/indicators/search?'))
      .map(query)
      .filter((params) => params.get('limit') === '1')
      .map((params) => params.get('displayGroup'));
  }

  const OTHER_TYPES = ['NHS regions', 'Integrated care boards', 'Local authorities'];

  it.each([
    {
      name: 'opens on statistical regions without counting when the topic has data for them',
      withData: ['Statistical regions', 'NHS regions'],
      search: '',
      opens: 'Statistical regions',
      total: 1,
      counted: [],
    },
    {
      name: 'opens on the first type with data, counting only the other three',
      withData: ['Integrated care boards', 'Local authorities'],
      search: '',
      opens: 'Integrated care boards',
      total: 1,
      counted: OTHER_TYPES,
    },
    {
      name: 'stays on statistical regions when the topic has data for no type',
      withData: [],
      search: '',
      opens: 'Statistical regions',
      total: 0,
      counted: OTHER_TYPES,
    },
    {
      name: 'counts only statistical regions when filters hide the data the topic has for them',
      withData: ['Statistical regions', 'NHS regions'],
      search: '&q=nothing',
      opens: 'Statistical regions',
      total: 0,
      counted: ['Statistical regions'],
    },
    {
      name: 'counts the other three for a filtered topic with no statistical regions data',
      withData: ['NHS regions'],
      search: '&q=nothing',
      opens: 'NHS regions',
      total: 0,
      counted: ['Statistical regions', ...OTHER_TYPES],
    },
    {
      name: 'keeps the type the link names without counting',
      withData: ['Statistical regions'],
      search: '&geo=NHS+regions',
      opens: 'NHS regions',
      total: 0,
      counted: [],
    },
  ])('$name', async ({ withData, search, opens, total, counted }) => {
    const api = apiWithDataFor(withData);
    const { content } = await loadTopic(
      loaderArgs(api, { slug: 'topic-a' }, `?tab-topic=areas${search}`),
    );
    expect(content?.search.geoLevels).toEqual([opens]);
    expect(content?.search.searchResult.total).toBe(total);
    expect(countedTypes(api)).toEqual(counted);
  });

  const westSussex = { code: 'E10000032', name: 'West Sussex', displayGroup: 'Local authorities' };

  it.each([
    {
      name: 'stays on statistical regions without counting when the link chooses one of them',
      areas: [{ code: 'E12000007', name: 'London', displayGroup: 'Statistical regions' }],
      opens: 'Statistical regions',
      chosen: ['E12000007'],
      total: 0,
      counted: [],
    },
    {
      name: 'opens on the type of an area chosen on another tab, without counting',
      areas: [westSussex],
      opens: 'Local authorities',
      chosen: ['E10000032'],
      total: 0,
      counted: [],
    },
    {
      name: 'opens on the type of the first area chosen, as the Overview shows it',
      areas: [
        westSussex,
        { code: 'E12000008', name: 'South East', displayGroup: 'Statistical regions' },
      ],
      opens: 'Local authorities',
      chosen: ['E10000032'],
      total: 0,
      counted: [],
    },
    {
      name: 'falls back from a lower-tier local authority, which Area summaries does not list',
      areas: [{ code: 'E07000226', name: 'Crawley', displayGroup: 'Local authorities' }],
      opens: 'NHS regions',
      chosen: [],
      total: 1,
      counted: OTHER_TYPES,
    },
    {
      name: 'falls back from an area of a type Area summaries does not offer',
      areas: [
        {
          code: 'E02000001',
          name: 'City of London 001',
          displayGroup: 'Middle-layer super output areas',
        },
      ],
      opens: 'NHS regions',
      chosen: [],
      total: 1,
      counted: OTHER_TYPES,
    },
  ])('$name', async ({ areas, opens, chosen, total, counted }) => {
    const api = apiWithDataFor(['NHS regions'], true, areas);
    const ga = areas.map(({ code }) => `&ga=${code}`).join('');
    const { content } = await loadTopic(
      loaderArgs(api, { slug: 'topic-a' }, `?tab-topic=areas${ga}`),
    );
    expect(content?.search.geoLevels).toEqual([opens]);
    expect(content?.search.gaCodes).toEqual(chosen);
    expect(content?.search.searchResult.total).toBe(total);
    expect(countedTypes(api)).toEqual(counted);
  });

  it('keeps the type the link names over the type of the area chosen', async () => {
    const api = apiWithDataFor(['NHS regions'], true, [westSussex]);
    const { content } = await loadTopic(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=areas&geo=NHS+regions&ga=E10000032'),
    );
    expect(content?.search.geoLevels).toEqual(['NHS regions']);
    expect(content?.search.gaCodes).toEqual([]);
  });

  it('treats an empty type in the link as no type', async () => {
    const api = apiWithDataFor(['NHS regions'], true, [westSussex]);
    const { content } = await loadTopic(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=areas&geo=&ga=E10000032'),
    );
    expect(content?.search.geoLevels).toEqual(['Local authorities']);
    expect(content?.search.gaCodes).toEqual(['E10000032']);
  });

  it('looks the chosen area up once for every section of the page', async () => {
    const api = apiWithDataFor(['NHS regions'], true, [westSussex]);
    const page = await loadTopicPage(
      loaderArgs(api, { slug: 'topic-a' }, '?tab-topic=areas&ga=E10000032'),
    );
    const [, , areas] = await Promise.all([page.overview, page.content, page.areas]);
    expect(areas?.search.geoLevels).toEqual(['Local authorities']);
    expect(paths(api).filter((path) => path.startsWith('/api/areas/lookup'))).toEqual([
      '/api/areas/lookup?areaCode=E10000032',
    ]);
  });

  it.each(['', '&q=nothing'])(
    'counts no type for a topic with no indicators (%j)',
    async (search) => {
      const api = apiWithDataFor([], false);
      const { content } = await loadTopic(
        loaderArgs(api, { slug: 'topic-a' }, `?tab-topic=areas${search}`),
      );
      expect(content?.search.geoLevels).toEqual(['Statistical regions']);
      expect(countedTypes(api)).toEqual([]);
    },
  );
});
