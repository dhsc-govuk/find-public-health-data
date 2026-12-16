import type { Repositories, Topic } from '@fphd/db';
import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@fphd/utils/slug';
import { Router } from 'express';

import { pickAreaCodes, type TopicDetail, type TopicSummary } from './contract.ts';

function toSummary({ slug, title, description, createdAt, updatedAt }: Topic): TopicSummary {
  return {
    slug,
    title,
    description,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

/**
 * A topic is found by its slug in any case, or by a slug it carried before a rename, and both
 * answer 200 with the current slug: a client that kept an old address is served, not
 * redirected. A segment that isn't a slug names no topic, so it never reaches the database.
 */
async function findTopic(
  topics: Repositories['topics'],
  segment: string,
): Promise<Topic | undefined> {
  const slug = segment.toLowerCase();

  return SLUG_PATTERN.test(slug) && slug.length <= SLUG_MAX_LENGTH
    ? topics.findBySlug(slug)
    : undefined;
}

/**
 * Topics are public data, so both APIs mount this unchanged — internal-api is a superset of
 * the public surface by mounting the same routers, not by re-declaring them.
 */
export function topicsRouter(topics: Repositories['topics']): Router {
  const router = Router();

  router.get('/api/topics', async (_request, response) => {
    response.status(200).json((await topics.list()).map(toSummary));
  });

  router.get('/api/topics/:slug', async (request, response) => {
    const topic = await findTopic(topics, request.params.slug);

    if (!topic) {
      response.status(404).json({ error: 'not_found' });
      return;
    }

    const [subtopics, highlightedShortIds, content] = await Promise.all([
      topics.listSubtopics(topic.slug),
      topics.listHighlights(topic.slug),
      topics.findContent(topic.slug),
    ]);
    response.status(200).json({
      ...toSummary(topic),
      subtopics,
      highlightedShortIds,
      content,
    } satisfies TopicDetail);
  });

  router.get('/api/topics/:slug/trends', async (request, response) => {
    const [areaCode] = pickAreaCodes(request.query.areaCode ?? ENGLAND_AREA_CODE, 1);
    const topic = areaCode ? await findTopic(topics, request.params.slug) : undefined;
    if (!areaCode || !topic) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    response.status(200).json(await topics.trendSummary(topic.slug, areaCode));
  });

  return router;
}
