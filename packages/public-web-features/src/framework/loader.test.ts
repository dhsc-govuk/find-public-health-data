import { fails } from '@fphd/web-server/testing';
import { describe, expect, it } from 'vitest';
import { loadTopic } from '../topic/loader.ts';
import { framework, frameworkApi, frameworkArgs, frameworkPath } from './fixtures.testing.ts';
import { loadFrameworkPage, loadFrameworks } from './loader.ts';

describe('framework loaders', () => {
  it('loads the framework index through its public API contract', async () => {
    const api = frameworkApi();
    expect(await loadFrameworks(frameworkArgs(api))).toEqual([
      { slug: framework.slug, title: framework.title, description: 'About the framework.' },
    ]);
    expect(api.calls.map(({ path }) => path)).toEqual(['/api/frameworks']);
  });
  it('renders all tabs for a framework with zero indicators', async () => {
    const api = frameworkApi();
    const data = await loadFrameworkPage(frameworkArgs(api));
    expect(data.topic).toEqual(framework);
    expect((await data.overview)?.trends.total).toBe(0);
    expect((await data.content)?.table.rows).toEqual([]);
    expect(data.pageContent.summary?.markdownHtml).toContain('Another paragraph.');
    expect((await data.areas)?.table.rows).toEqual([]);
    for (const call of api.calls.filter(
      ({ path }) =>
        path.startsWith('/api/indicators/search') || path.startsWith('/api/indicators/facets'),
    )) {
      const params = new URL(call.path, 'http://api').searchParams;
      expect(params.getAll('fw')).toEqual([framework.classificationSlug]);
      expect(params.has('t')).toBe(false);
    }
  });
  it('pins framework membership and omits subtopic filters and ordering', async () => {
    const api = frameworkApi();
    const data = await loadTopic(
      frameworkArgs(api, '?tab-topic=data&fw=other&subtopic=ignored&sort=subtopic-desc'),
      undefined,
      'framework',
    );
    expect(data.content?.listing.sort).toBe('name-asc');
    expect(data.content?.search.frameworks).toEqual([]);
    for (const call of api.calls.filter(({ path }) => path.startsWith('/api/indicators/search'))) {
      const params = new URL(call.path, 'http://api').searchParams;
      expect(params.getAll('fw')).toEqual([framework.classificationSlug]);
      expect(params.has('subtopic')).toBe(false);
    }
  });
  it('ignores topic filters, which a framework page has no control to show or clear', async () => {
    const api = frameworkApi(false, {
      'GET /api/indicators/facets': {
        topics: [{ slug: 'cancer', title: 'Cancer' }],
        classifications: [],
        sources: [],
        valueTypes: [],
        yearTypes: [],
      },
    });
    const data = await loadTopic(
      frameworkArgs(api, '?tab-topic=data&t=cancer&t-add=cancer'),
      undefined,
      'framework',
    );
    expect(data.content?.search.topics).toEqual([]);
    const searches = api.calls.filter(({ path }) => path.startsWith('/api/indicators/search'));
    expect(searches).not.toEqual([]);
    for (const { path } of searches)
      expect(new URL(path, 'http://api').searchParams.has('t')).toBe(false);
  });
  it('counts area-summary geography types using the classification slug', async () => {
    const api = frameworkApi(false, {
      'GET /api/indicators/facets': {
        topics: [],
        classifications: [
          { dimension: 'framework', slug: framework.classificationSlug, name: framework.title },
        ],
        sources: [],
        valueTypes: [],
        yearTypes: [],
      },
    });
    await loadTopic(frameworkArgs(api, '?tab-topic=areas&q=missing'), undefined, 'framework');
    const counts = api.calls
      .filter(({ path }) => path.startsWith('/api/indicators/search?'))
      .map(({ path }) => new URL(path, 'http://api').searchParams)
      .filter((params) => params.get('limit') === '1');
    expect(counts.map((params) => params.get('displayGroup'))).toEqual([
      'Statistical regions',
      'NHS regions',
      'Integrated care boards',
      'Local authorities',
    ]);
    for (const params of counts)
      expect(params.getAll('fw')).toEqual([framework.classificationSlug]);
  });
  it('keeps canonical redirects on the framework path', async () => {
    const api = frameworkApi(false, {
      [`GET /api/frameworks/${framework.slug.toUpperCase()}`]: framework,
    });
    const response = await loadFrameworkPage(
      frameworkArgs(api, '?tab-topic=data', framework.slug.toUpperCase()),
    ).catch((error: unknown) => error);
    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(301);
    expect((response as Response).headers.get('Location')).toBe(`${frameworkPath}?tab-topic=data`);
  });
  it('redirects filter additions to the framework page before streaming', async () => {
    const api = frameworkApi();
    const response = await loadFrameworkPage(frameworkArgs(api, '?it-add=unknown')).catch(
      (error: unknown) => error,
    );
    expect(response).toBeInstanceOf(Response);
    expect((response as Response).headers.get('Location')).toContain(frameworkPath);
  });
  it('encodes the slug, so it cannot reach another API route', async () => {
    const path = '/api/frameworks/..%2Finternal';
    const api = frameworkApi(false, {
      [`GET ${path}`]: fails(new Response('Not found', { status: 404 })),
    });
    await expect(loadFrameworkPage(frameworkArgs(api, '', '../internal'))).rejects.toMatchObject({
      status: 404,
    });
    expect(api.calls.map((call) => call.path)).toEqual([path]);
  });
  it('propagates a missing framework as a not-found response', async () => {
    const api = frameworkApi(false, {
      [`GET /api/frameworks/${framework.slug}`]: fails(new Response('Not found', { status: 404 })),
    });
    await expect(loadFrameworkPage(frameworkArgs(api))).rejects.toMatchObject({ status: 404 });
  });
});
