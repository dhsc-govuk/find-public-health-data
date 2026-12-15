import type { Topic } from '@fphd/db';
import { createFakeRepositories, type FakeRepositoryOverrides } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import express, { type Express } from 'express';
import { describe, expect, it } from 'vitest';

import { topicsRouter } from './topics.ts';

const topicA: Topic = {
  id: '00000000-0000-7000-8000-000000000001',
  slug: 'topic-a',
  title: 'Topic A',
  description: 'All about topic A.',
  createdAt: new Date('2024-01-01T00:00:00.000Z'),
  updatedAt: new Date('2024-01-02T00:00:00.000Z'),
};

/** The diabetes topic's id in the core data import, which its reviewed content is keyed by. */
const DIABETES_ID = '019f93b8-2b47-75d0-b03a-edb8e3fdd4b8';

const topicB: Topic = {
  id: '00000000-0000-7000-8000-000000000002',
  slug: 'topic-b',
  title: 'Topic B',
  description: 'All about topic B.',
  createdAt: new Date('2024-02-01T00:00:00.000Z'),
  updatedAt: new Date('2024-02-02T00:00:00.000Z'),
};

// The router alone, on a bare Express app: these tests cover its responses, not what
// `createApiApp` wraps around it. The sibling router tests build their apps the same way.
function createTestApp(overrides: FakeRepositoryOverrides['topics'] = {}): Express {
  const app = express();

  app.use(topicsRouter(createFakeRepositories({ topics: overrides }).topics));

  return app;
}

describe('GET /api/topics', () => {
  it('lists topics in the order the repository returns them, as ISO timestamps', async () => {
    const app = createTestApp({ list: async () => [topicA, topicB] });

    const response = await request(app).get('/api/topics');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      {
        slug: 'topic-a',
        title: 'Topic A',
        description: 'All about topic A.',
        createdAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2024-01-02T00:00:00.000Z',
      },
      {
        slug: 'topic-b',
        title: 'Topic B',
        description: 'All about topic B.',
        createdAt: '2024-02-01T00:00:00.000Z',
        updatedAt: '2024-02-02T00:00:00.000Z',
      },
    ]);
  });

  it('does not leak the internal row id in a topic listing', async () => {
    const app = createTestApp({ list: async () => [topicA] });

    const response = await request(app).get('/api/topics');

    expect(response.body[0]).not.toHaveProperty('id');
  });
});

describe('GET /api/topics/:slug', () => {
  it('finds a topic by slug, as ISO timestamps', async () => {
    const app = createTestApp({
      findBySlug: async () => topicA,
      listSubtopics: async () => [],
      listHighlights: async () => [],
    });

    const response = await request(app).get('/api/topics/topic-a');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      content: null,
      subtopics: [],
      highlightedShortIds: [],
      slug: 'topic-a',
      title: 'Topic A',
      description: 'All about topic A.',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-02T00:00:00.000Z',
    });
  });

  it('does not leak the internal row id in a topic detail', async () => {
    const app = createTestApp({
      findBySlug: async () => topicA,
      listSubtopics: async () => [],
      listHighlights: async () => [],
    });

    const response = await request(app).get('/api/topics/topic-a');

    expect(response.body).not.toHaveProperty('id');
  });

  it('returns the standard not-found body for an unknown slug', async () => {
    const app = createTestApp({ findBySlug: async () => undefined });

    const response = await request(app).get('/api/topics/no-such-topic');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });

  it('answers a case variant or an earlier slug with the topic and its current slug', async () => {
    const asked: string[] = [];
    const app = createTestApp({
      findBySlug: async (slug) => {
        asked.push(slug);
        return topicA;
      },
      listSubtopics: async () => [],
      listHighlights: async () => [],
    });

    const variant = await request(app).get('/api/topics/Topic-A');
    const earlier = await request(app).get('/api/topics/topic-a-before');

    expect([variant.status, earlier.status]).toEqual([200, 200]);
    expect([variant.body.slug, earlier.body.slug]).toEqual(['topic-a', 'topic-a']);
    expect(asked).toEqual(['topic-a', 'topic-a-before']);
  });

  it("serves the topic's highlighted indicators, as the repository lists them", async () => {
    let asked: string | undefined;
    const app = createTestApp({
      findBySlug: async () => topicA,
      listSubtopics: async () => [],
      listHighlights: async (slug) => {
        asked = slug;
        return [93995, 241];
      },
    });

    const response = await request(app).get('/api/topics/topic-a');

    expect(response.body.highlightedShortIds).toEqual([93995, 241]);
    expect(asked).toBe('topic-a');
  });

  it('serves reviewed diabetes overview and publication links', async () => {
    const app = createTestApp({
      findBySlug: async () => ({ ...topicA, id: DIABETES_ID, slug: 'diabetes' }),
      listSubtopics: async () => [{ slug: 'prevalence-and-risk', title: 'Prevalence and risk' }],
      listHighlights: async () => [],
    });
    const response = await request(app).get('/api/topics/diabetes');
    expect(response.body.subtopics).toEqual([
      { slug: 'prevalence-and-risk', title: 'Prevalence and risk' },
    ]);
    expect(response.body.content.moreInformation.sections[0].links[0].url).toBe(
      'https://www.gov.uk/government/statistics/diabetes-profile-update-april-2026',
    );
  });

  it("keeps a topic's content after a rename, because it follows the topic id", async () => {
    const app = createTestApp({
      findBySlug: async () => ({ ...topicA, id: DIABETES_ID, slug: 'diabetes-mellitus' }),
      listSubtopics: async () => [],
      listHighlights: async () => [],
    });

    const response = await request(app).get('/api/topics/diabetes-mellitus');

    expect(response.body.content.overviewIntro).toMatch(/^Diabetes is one of/);
  });

  it('serves no content for another topic, even under the slug diabetes had', async () => {
    const app = createTestApp({
      findBySlug: async () => ({ ...topicA, slug: 'diabetes' }),
      listSubtopics: async () => [],
      listHighlights: async () => [],
    });

    const response = await request(app).get('/api/topics/diabetes');

    expect(response.body.content).toBeNull();
  });
});

const EMPTY_SUMMARY = {
  total: 0,
  better: 0,
  worse: 0,
  unchanged: 0,
  increasing: 0,
  decreasing: 0,
  unavailable: 0,
};

describe('GET /api/topics/:slug/trends', () => {
  it('serves the repository trend summary for a published topic', async () => {
    const summary = {
      total: 54,
      better: 4,
      worse: 1,
      unchanged: 2,
      increasing: 13,
      decreasing: 0,
      unavailable: 34,
    };
    const areas: string[] = [];
    const app = createTestApp({
      findBySlug: async () => topicA,
      trendSummary: async (_slug, areaCode) => {
        areas.push(areaCode ?? '');
        return summary;
      },
    });
    const response = await request(app).get('/api/topics/topic-a/trends');
    expect(response.status).toBe(200);
    expect(response.body).toEqual(summary);
    expect(areas).toEqual(['E92000001']);
  });

  it('counts the trends for the area named by areaCode', async () => {
    const areas: string[] = [];
    const app = createTestApp({
      findBySlug: async () => topicA,
      trendSummary: async (_slug, areaCode) => {
        areas.push(areaCode ?? '');
        return { ...EMPTY_SUMMARY, total: 1, better: 1 };
      },
    });
    const response = await request(app).get('/api/topics/topic-a/trends?areaCode=E10000032');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...EMPTY_SUMMARY, total: 1, better: 1 });
    expect(areas).toEqual(['E10000032']);
  });

  it.each(['E10000032%3B', 'E10000032-'])(
    'answers areaCode=%s with not-found without touching the repository',
    async (code) => {
      const response = await request(createTestApp()).get(
        `/api/topics/topic-a/trends?areaCode=${code}`,
      );
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'not_found' });
    },
  );
});

describe('a segment that is not a slug', () => {
  it.each([
    '/api/topics/%00',
    '/api/topics/%00/trends',
    '/api/topics/topic%7Fa',
    '/api/topics/topic_a',
    `/api/topics/${'a'.repeat(201)}`,
  ])('answers %s with not-found without touching the repository', async (path) => {
    // No stub: reaching the repository would throw and answer 500.
    const response = await request(createTestApp()).get(path);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'not_found' });
  });
});
