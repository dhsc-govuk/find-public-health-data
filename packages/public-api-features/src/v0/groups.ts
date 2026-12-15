import type { GroupRows, Repositories } from '@fphd/db';
import type { ClassificationDimension } from '@fphd/utils/classification-dimension';
import { SLUG_PATTERN, slugify } from '@fphd/utils/slug';
import { Router } from 'express';

import {
  listParam,
  matchesWords,
  negotiate,
  notModified,
  parseQuery,
  searchParam,
  searchWords,
  sendTable,
  withSlugs,
} from './http.ts';

/** A topic's slug, or a subtopic's: its topic's slug, `--` and its own. */
const TOPIC_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*(--[a-z0-9]+(-[a-z0-9]+)*)?$/;

/**
 * A subtopic's slug is unique only within its topic: two topics have a "stroke" subtopic. Its
 * public slug carries its topic's, so it says which topic it belongs to. No slug contains `--`,
 * so the two can't clash.
 */
export function subtopicSlug(topicSlug: string, slug: string): string {
  return `${topicSlug}--${slug}`;
}

/** The indicator groups other than topics, by their parameter, with the dimension behind each. */
export const CLASSIFICATION_GROUPS = {
  indicatorType: 'indicator_type',
  lifeStage: 'life_stage',
  riskFactor: 'risk_factor',
  framework: 'framework',
} as const satisfies Record<string, ClassificationDimension>;

/**
 * A classification's public slug. The service prefixes each slug with its group
 * (`life-stage-children`), which a parameter of the group's own makes redundant.
 */
export function classificationSlug(dimension: string, slug: string): string {
  const prefix = `${dimension.replaceAll('_', '-')}-`;
  return slug.startsWith(prefix) ? slug.slice(prefix.length) : slug;
}

/** The parameters that choose indicators by group. Within one, any value matches. */
export const groupQueryShape = {
  topic: listParam(TOPIC_SLUG_PATTERN, 'topic or subtopic slugs'),
  indicatorType: listParam(SLUG_PATTERN, 'indicator type slugs'),
  lifeStage: listParam(SLUG_PATTERN, 'life stage slugs'),
  riskFactor: listParam(SLUG_PATTERN, 'risk factor slugs'),
  breakdownAvailable: listParam(SLUG_PATTERN, 'dimension slugs'),
  framework: listParam(SLUG_PATTERN, 'framework slugs'),
  valueType: listParam(SLUG_PATTERN, 'value type slugs'),
  source: listParam(SLUG_PATTERN, 'data source slugs'),
} as const;

export type GroupParam = keyof typeof groupQueryShape;

/** The filter every list takes: its own items, by slug. */
export const slugQuery = { slug: listParam(SLUG_PATTERN, 'slugs') } as const;

export const GROUP_PARAMS = Object.keys(groupQueryShape) as GroupParam[];

export interface Topic {
  slug: string;
  name: string;
  description: string | null;
  topic: string | null;
}

const TOPIC_COLUMNS = ['slug', 'name', 'description', 'topic'] as const;
const GROUP_VALUE_COLUMNS = ['slug', 'name'] as const;
const SOURCE_COLUMNS = ['slug', 'name', 'url'] as const;

export function toTopic(row: GroupRows['topics'][number]): Topic {
  return {
    slug: row.topicSlug === null ? row.slug : subtopicSlug(row.topicSlug, row.slug),
    name: row.name,
    description: row.description,
    topic: row.topicSlug,
  };
}

/**
 * The topics and subtopics that match search text, name matches first. A subtopic is listed
 * without its topic unless the topic matches too.
 */
export function searchTopics(topics: readonly Topic[], q: string): Topic[] {
  const words = searchWords(q);
  const byName = topics.filter(({ name }) => matchesWords(words, name));
  const byDescription = topics.filter(
    (topic) =>
      !byName.includes(topic) && matchesWords(words, `${topic.name} ${topic.description ?? ''}`),
  );
  return [...byName, ...byDescription];
}

export function groupsRouter(reference: Repositories['reference']): Router {
  const router = Router();

  router.get('/v0/topics', async (request, response) => {
    const query = parseQuery(request, response, {
      q: searchParam(),
      slug: listParam(TOPIC_SLUG_PATTERN, 'topic or subtopic slugs'),
    });
    if (query === undefined) return;
    const format = negotiate(request, response, ['csv', 'json']);
    if (format === undefined) return;
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const topics = withSlugs((await reference.listGroups()).topics.map(toTopic), query.slug);
    sendTable(
      response,
      format,
      TOPIC_COLUMNS,
      query.q === undefined ? topics : searchTopics(topics, query.q),
    );
  });

  const classificationRoutes = {
    '/v0/indicator-types': 'indicator_type',
    '/v0/life-stages': 'life_stage',
    '/v0/risk-factors': 'risk_factor',
    '/v0/frameworks': 'framework',
  } as const satisfies Record<string, ClassificationDimension>;

  for (const [path, dimension] of Object.entries(classificationRoutes)) {
    router.get(path, async (request, response) => {
      const query = parseQuery(request, response, slugQuery);
      if (query === undefined) return;
      const format = negotiate(request, response, ['csv', 'json']);
      if (format === undefined) return;
      if (notModified(request, response, await reference.dataVersion(), format)) return;

      const values = (await reference.listGroups()).classifications
        .filter((row) => row.dimension === dimension)
        .map((row) => ({ slug: classificationSlug(row.dimension, row.slug), name: row.name }));
      sendTable(response, format, GROUP_VALUE_COLUMNS, withSlugs(values, query.slug));
    });
  }

  router.get('/v0/value-types', async (request, response) => {
    const query = parseQuery(request, response, slugQuery);
    if (query === undefined) return;
    const format = negotiate(request, response, ['csv', 'json']);
    if (format === undefined) return;
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const values = (await reference.listGroups()).valueTypes.map(({ name }) => ({
      slug: slugify(name),
      name,
    }));
    sendTable(response, format, GROUP_VALUE_COLUMNS, withSlugs(values, query.slug));
  });

  router.get('/v0/sources', async (request, response) => {
    const query = parseQuery(request, response, { q: searchParam(), ...slugQuery });
    if (query === undefined) return;
    const format = negotiate(request, response, ['csv', 'json']);
    if (format === undefined) return;
    if (notModified(request, response, await reference.dataVersion(), format)) return;

    const words = query.q === undefined ? [] : searchWords(query.q);
    const sources = (await reference.listGroups()).sources
      .filter(({ name }) => matchesWords(words, name))
      .map(({ name, url }) => ({ slug: slugify(name), name, url }));
    sendTable(response, format, SOURCE_COLUMNS, withSlugs(sources, query.slug));
  });

  return router;
}
