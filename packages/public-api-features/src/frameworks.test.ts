import type { Framework } from '@fphd/db';
import { createFakeRepositories, type FakeRepositoryOverrides } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { frameworkContent } from './framework-content.ts';
import { frameworksRouter } from './frameworks.ts';

const slugs = Object.keys(frameworkContent);
const frameworks: Framework[] = Object.values(frameworkContent).map(
  ({ classificationSlug }, index) => ({
    id: `00000000-0000-7000-8000-00000000000${index}`,
    slug: classificationSlug,
    name: 'Stored name',
    dimension: 'framework',
    position: index,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  }),
);
const trends = {
  total: 0,
  better: 0,
  worse: 0,
  unchanged: 0,
  increasing: 0,
  decreasing: 0,
  unavailable: 0,
};
function app(overrides: FakeRepositoryOverrides['frameworks'] = {}) {
  return express().use(
    frameworksRouter(createFakeRepositories({ frameworks: overrides }).frameworks),
  );
}

describe('frameworksRouter', () => {
  it('lists only published frameworks with content in editorial order and without row ids', async () => {
    const response = await request(
      app({
        list: async () =>
          [...frameworks]
            .reverse()
            .concat(frameworks.map((row) => ({ ...row, slug: 'other-framework' }))),
      }),
    ).get('/api/frameworks');
    expect(response.status).toBe(200);
    expect(response.body).toEqual(
      slugs.map((slug) => {
        const entry = frameworkContent[slug];
        if (!entry) throw new Error('Framework content fixture missing');
        const { title, description } = entry;
        return { slug, title, description };
      }),
    );
  });
  it('omits a content entry whose classification is absent', async () => {
    const response = await request(app({ list: async () => [] })).get('/api/frameworks');
    expect(response.body).toEqual([]);
  });
  it.each(slugs)('serves %s even with no indicators', async (slug) => {
    const findBySlug = vi.fn(async (classificationSlug: string) =>
      frameworks.find((entry) => entry.slug === classificationSlug),
    );
    const response = await request(app({ findBySlug })).get(
      `/api/frameworks/${slug.toUpperCase()}`,
    );
    expect(response.status).toBe(200);
    expect(response.body).toEqual(frameworkContent[slug]);
    expect(response.body).not.toHaveProperty('id');
    expect(findBySlug).toHaveBeenCalledWith(frameworkContent[slug]?.classificationSlug);
  });
  it.each(frameworks)(
    'returns not found for the old classification URL $slug',
    async ({ slug }) => {
      const findBySlug = vi.fn(async () => frameworks[0]);
      const trendSummary = vi.fn(async () => trends);
      const api = app({ findBySlug, trendSummary });
      const responses = await Promise.all(
        ['', '/trends'].map((suffix) => request(api).get(`/api/frameworks/${slug}${suffix}`)),
      );
      for (const response of responses) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: 'not_found' });
      }
      expect(findBySlug).not.toHaveBeenCalled();
      expect(trendSummary).not.toHaveBeenCalled();
    },
  );
  it.each(['unknown', 'framework-without-content', slugs[0]])(
    'returns not found for unavailable framework %s',
    async (slug) => {
      const response = await request(app({ findBySlug: async () => undefined })).get(
        `/api/frameworks/${slug}`,
      );
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'not_found' });
    },
  );
  it.each(['bad_slug', 'x'.repeat(201)])(
    'returns not found for %s, which is not a slug, without reading the repository',
    async (slug) => {
      const findBySlug = vi.fn(async () => frameworks[0]);
      const response = await request(app({ findBySlug })).get(`/api/frameworks/${slug}`);
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'not_found' });
      expect(findBySlug).not.toHaveBeenCalled();
    },
  );
  it('leaves paths and methods it does not serve to the application', async () => {
    const fallback = express()
      .use(frameworksRouter(createFakeRepositories({}).frameworks))
      .use((_request, response) => {
        response.status(404).json({ error: 'fallback' });
      });
    const responses = await Promise.all([
      request(fallback).get('/api/frameworks/bad_slug/nonexistent'),
      request(fallback).post('/api/frameworks/bad_slug'),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'fallback' });
    }
  });
  it.each(['', '?areaCode=E06000052'])('returns scoped trend counts for %s', async (query) => {
    const trendSummary = vi.fn(async () => trends);
    const response = await request(
      app({ findBySlug: async () => frameworks[0], trendSummary }),
    ).get(`/api/frameworks/${slugs[0]}/trends${query}`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(trends);
    expect(trendSummary).toHaveBeenCalledWith(
      frameworks[0]?.slug,
      query ? 'E06000052' : 'E92000001',
    );
  });
  it('returns not found for an invalid trend area', async () => {
    const response = await request(app({ findBySlug: async () => frameworks[0] })).get(
      `/api/frameworks/${slugs[0]}/trends?areaCode=bad%20area`,
    );
    expect(response.status).toBe(404);
  });
});
