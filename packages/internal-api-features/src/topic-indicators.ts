import { type RequestAuthenticator, requireApiActor, requireUser } from '@fphd/api-server';
import { canManage } from '@fphd/auth/permissions';
import { type Request, type Response, Router } from 'express';

import {
  indicatorIdSchema,
  type TopicIndicatorHighlightError,
  type TopicIndicatorTagError,
  type TopicIndicatorUntagError,
  topicIdSchema,
  topicIndicatorHighlightSchema,
  topicIndicatorTagsSchema,
} from './contract.ts';
import type { InternalTopicRepository } from './repositories.ts';
import type { TopicIndicatorRow } from './topic-membership-repository.ts';

/**
 * Answers a list of the topic's indicators, or 400 for an unparseable id and 404 for a topic that
 * does not exist.
 */
async function sendIndicators(
  request: Request,
  response: Response,
  list: (topicId: string) => Promise<TopicIndicatorRow[] | undefined>,
): Promise<void> {
  const id = topicIdSchema.safeParse(request.params.id);

  if (!id.success) {
    response.status(400).json({ error: 'invalid_id' });
    return;
  }

  const indicators = await list(id.data);

  if (indicators === undefined) {
    response.status(404).json({ error: 'not_found' });
    return;
  }

  response.status(200).json({ indicators });
}

/**
 * Tagging indicators to a topic, untagging them and highlighting them, from the topic's Indicators
 * tab. Each write
 * changes the indicator's published version and its open update alike; see
 * `topic-membership-repository.ts`. Mounted only by `internal-api`.
 */
export function internalTopicIndicatorsRouter(
  topics: InternalTopicRepository,
  session: RequestAuthenticator,
): Router {
  const router = Router();
  const requireManager = requireUser(session, canManage);

  router.get('/api/internal/topics/:id/indicators', requireManager, (request, response) =>
    sendIndicators(request, response, topics.listIndicators),
  );

  router.get('/api/internal/topics/:id/taggable-indicators', requireManager, (request, response) =>
    sendIndicators(request, response, topics.listTaggableIndicators),
  );

  router.post('/api/internal/topics/:id/indicators', requireManager, async (request, response) => {
    const id = topicIdSchema.safeParse(request.params.id);

    if (!id.success) {
      response.status(400).json({ error: 'invalid_id' } satisfies TopicIndicatorTagError);
      return;
    }

    const submission = topicIndicatorTagsSchema.safeParse(request.body);

    if (!submission.success) {
      response.status(400).json({ error: 'validation_failed' } satisfies TopicIndicatorTagError);
      return;
    }

    const result = await topics.tagIndicators(
      id.data,
      submission.data.tags,
      requireApiActor(request, response),
    );

    if (!result.ok) {
      if (result.reason === 'not_found') {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      response
        .status(409)
        .json(
          (result.reason === 'not_published'
            ? { error: 'not_published', indicatorIds: result.indicatorIds }
            : { error: 'unknown_subtopic' }) satisfies TopicIndicatorTagError,
        );
      return;
    }

    request.log.info(
      { topicId: id.data, asked: submission.data.tags.length, tagged: result.tagged },
      'Indicators tagged to topic',
    );
    response.status(200).json({ tagged: result.tagged });
  });

  router.delete(
    '/api/internal/topics/:id/indicators/:indicatorId',
    requireManager,
    async (request, response) => {
      const id = topicIdSchema.safeParse(request.params.id);
      const indicatorId = indicatorIdSchema.safeParse(request.params.indicatorId);

      if (!id.success || !indicatorId.success) {
        response.status(400).json({ error: 'invalid_id' });
        return;
      }

      const result = await topics.untagIndicator(
        id.data,
        indicatorId.data,
        requireApiActor(request, response),
      );

      if (!result.ok) {
        if (result.reason === 'not_found') {
          response.status(404).json({ error: 'not_found' });
        } else {
          response.status(409).json({ error: result.reason } satisfies TopicIndicatorUntagError);
        }
        return;
      }

      if (!result.changed) {
        response.status(409).json({ error: 'not_tagged' } satisfies TopicIndicatorUntagError);
        return;
      }

      request.log.info(
        { topicId: id.data, indicatorId: indicatorId.data },
        'Indicator untagged from topic',
      );
      response.status(204).end();
    },
  );

  router.put(
    '/api/internal/topics/:id/indicators/:indicatorId/highlight',
    requireManager,
    async (request, response) => {
      const id = topicIdSchema.safeParse(request.params.id);
      const indicatorId = indicatorIdSchema.safeParse(request.params.indicatorId);

      if (!id.success || !indicatorId.success) {
        response.status(400).json({ error: 'invalid_id' } satisfies TopicIndicatorHighlightError);
        return;
      }

      const submission = topicIndicatorHighlightSchema.safeParse(request.body);

      if (!submission.success) {
        response
          .status(400)
          .json({ error: 'validation_failed' } satisfies TopicIndicatorHighlightError);
        return;
      }

      const result = await topics.setIndicatorHighlighted(
        id.data,
        indicatorId.data,
        submission.data.highlighted,
        requireApiActor(request, response),
      );

      if (!result.ok) {
        if (result.reason === 'not_found') {
          response.status(404).json({ error: 'not_found' });
          return;
        }
        response.status(409).json({ error: 'not_tagged' } satisfies TopicIndicatorHighlightError);
        return;
      }

      request.log.info(
        {
          topicId: id.data,
          indicatorId: indicatorId.data,
          highlighted: submission.data.highlighted,
          changed: result.changed,
        },
        'Indicator highlight set',
      );
      response.status(200).json({ changed: result.changed });
    },
  );

  return router;
}
