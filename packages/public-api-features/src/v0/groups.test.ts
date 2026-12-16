import type { ReferenceRepository } from '@fphd/db';
import { createFakeRepositories } from '@fphd/db/testing';
import { request } from '@fphd/express/testing';
import express from 'express';
import { describe, expect, it } from 'vitest';

import { classificationSlug, searchTopics, toTopic } from './groups.ts';
import { v0Routes } from './routes.ts';

const reference: Partial<ReferenceRepository> = {
  dataVersion: async () => 'v1',
  listGroups: async () => ({
    topics: [
      {
        slug: 'heart-and-kidney-disease',
        name: 'Heart and kidney disease',
        description: 'Heart conditions, stroke and kidney disease.',
        topicSlug: null,
      },
      { slug: 'stroke', name: 'Stroke', description: null, topicSlug: 'heart-and-kidney-disease' },
      { slug: 'mental-health', name: 'Mental health', description: null, topicSlug: null },
    ],
    classifications: [
      { dimension: 'life_stage', slug: 'life-stage-children', name: 'Children' },
      { dimension: 'risk_factor', slug: 'risk-factor-alcohol', name: 'Alcohol' },
    ],
    valueTypes: [{ name: 'Directly standardised rate' }],
    sources: [
      { name: 'Office for National Statistics', url: 'https://www.ons.gov.uk' },
      { name: 'NHS England', url: null },
    ],
  }),
};

function getJson(path: string) {
  const app = express();
  app.use(v0Routes(createFakeRepositories({ reference })));
  return request(app).get(path).set('Accept', 'application/json');
}

describe('groups', () => {
  it('drops the group prefix from classification slugs', () => {
    expect(classificationSlug('life_stage', 'life-stage-children')).toBe('children');
    expect(classificationSlug('framework', 'public-health-outcomes-framework')).toBe(
      'public-health-outcomes-framework',
    );
  });

  it('lists topics flat, each subtopic slugged under its topic', async () => {
    const response = await getJson('/v0/topics');

    expect(response.body.data).toEqual([
      {
        slug: 'heart-and-kidney-disease',
        name: 'Heart and kidney disease',
        description: 'Heart conditions, stroke and kidney disease.',
        topic: null,
      },
      {
        slug: 'heart-and-kidney-disease--stroke',
        name: 'Stroke',
        description: null,
        topic: 'heart-and-kidney-disease',
      },
      { slug: 'mental-health', name: 'Mental health', description: null, topic: null },
    ]);
  });

  it('finds topics by name before description', () => {
    const topics = [
      toTopic({ slug: 'a', name: 'Kidney health', description: null, topicSlug: null }),
      toTopic({
        slug: 'b',
        name: 'Heart',
        description: 'Includes kidney disease',
        topicSlug: null,
      }),
    ];

    expect(searchTopics(topics, 'kidney').map(({ slug }) => slug)).toEqual(['a', 'b']);
    expect(searchTopics(topics, 'lungs')).toEqual([]);
  });

  it('lists each classification group at its own route', async () => {
    expect((await getJson('/v0/life-stages')).body.data).toEqual([
      { slug: 'children', name: 'Children' },
    ]);
    expect((await getJson('/v0/risk-factors')).body.data).toEqual([
      { slug: 'alcohol', name: 'Alcohol' },
    ]);
    expect((await getJson('/v0/frameworks')).body.data).toEqual([]);
  });

  it('gives value types and sources slugs made from their names', async () => {
    expect((await getJson('/v0/value-types')).body.data).toEqual([
      { slug: 'directly-standardised-rate', name: 'Directly standardised rate' },
    ]);
    expect((await getJson('/v0/sources?q=national')).body.data).toEqual([
      {
        slug: 'office-for-national-statistics',
        name: 'Office for National Statistics',
        url: 'https://www.ons.gov.uk',
      },
    ]);
  });

  it('narrows every group list to the slugs asked for', async () => {
    const topics = await getJson('/v0/topics?slug=mental-health,heart-and-kidney-disease--stroke');
    expect(topics.body.data.map(({ slug }: { slug: string }) => slug)).toEqual([
      'heart-and-kidney-disease--stroke',
      'mental-health',
    ]);
    expect((await getJson('/v0/life-stages?slug=adults')).body.data).toEqual([]);
    expect((await getJson('/v0/sources?slug=nhs-england')).body.data).toEqual([
      { slug: 'nhs-england', name: 'NHS England', url: null },
    ]);
  });

  it('refuses a slug that no list could hold', async () => {
    expect((await getJson('/v0/value-types?slug=Not%20a%20slug')).status).toBe(400);
  });

  it('refuses blank search text', async () => {
    const response = await getJson('/v0/topics?q=%20');

    expect(response.status).toBe(400);
    expect(response.body.invalid_params).toEqual([{ name: 'q', reason: 'must not be blank' }]);
  });
});
