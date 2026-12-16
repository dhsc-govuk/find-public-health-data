import { type RequestAuthenticator, requireApiActor, requireUser } from '@fphd/api-server';
import { canManage } from '@fphd/auth/permissions';
import { slugify } from '@fphd/utils/slug';
import { Router } from 'express';

import {
  editVersionedSchema,
  TOPIC_NAME_TAKEN,
  type TopicAdminDetail,
  type TopicAdminDetailWithLinkCount,
  type TopicAdminSummary,
  type TopicDeleteError,
  type TopicUpdate,
  type TopicWritten,
  toFieldErrors,
  topicFieldSchema,
  topicIdSchema,
  topicUpdateSchema,
} from './contract.ts';
import { editVersion } from './edit-version.ts';
import type { InternalTopicRepository } from './repositories.ts';
import type { TopicRow, TopicWithEditor } from './topic-repository.ts';

function toSummary({
  id,
  slug,
  title,
  createdAt,
  updatedAt,
  lastEditedBy,
}: TopicWithEditor): TopicAdminSummary {
  return {
    id,
    slug,
    title,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    lastEditedBy,
  };
}

/** The version of the fields the rename form edits, which a save must send back. */
function topicVersion({ title, slug }: TopicRow): string {
  return editVersion({ title, slug });
}

function toWritten(topic: TopicRow): TopicWritten {
  return {
    id: topic.id,
    slug: topic.slug,
    title: topic.title,
    createdAt: topic.createdAt.toISOString(),
    updatedAt: topic.updatedAt.toISOString(),
    version: topicVersion(topic),
  };
}

function toDetail(topic: TopicWithEditor): TopicAdminDetail {
  return { ...toWritten(topic), lastEditedBy: topic.lastEditedBy };
}

/** The topic's address comes from its name. The form's schema has refused a name that yields none. */
function withSlug(submission: TopicUpdate) {
  return { ...submission, slug: slugify(submission.title) };
}

const SLUG_TAKEN = { error: 'slug_taken', fieldErrors: { title: TOPIC_NAME_TAKEN } } as const;

/**
 * The admin's view of topics, with the ids a write needs to address and who last changed each
 * one. Mounted only by `internal-api`; `public-api` must 404 every path here.
 */
export function internalTopicsRouter(
  topics: InternalTopicRepository,
  session: RequestAuthenticator,
): Router {
  const router = Router();
  const requireManager = requireUser(session, canManage);

  router.get('/api/internal/topics', requireManager, async (_request, response) => {
    response.status(200).json((await topics.list()).map(toSummary));
  });

  router.post('/api/internal/topics', requireManager, async (request, response) => {
    const submission = topicUpdateSchema.safeParse(request.body);

    if (!submission.success) {
      response.status(400).json({
        error: 'validation_failed',
        fieldErrors: toFieldErrors(submission.error, topicFieldSchema),
      });
      return;
    }

    const result = await topics.create(
      withSlug(submission.data),
      requireApiActor(request, response),
    );

    if (!result.ok) {
      response.status(409).json(SLUG_TAKEN);
      return;
    }

    request.log.info({ topicId: result.topic.id }, 'Topic created');
    response.status(201).json({ topic: toWritten(result.topic) });
  });

  router.get('/api/internal/topics/:id', requireManager, async (request, response) => {
    const id = topicIdSchema.safeParse(request.params.id);

    // Handing an unparseable id to the database would surface as a 500; it is a bad request.
    if (!id.success) {
      response.status(400).json({ error: 'invalid_id' });
      return;
    }

    const [topic, linkedIndicatorCount] = await Promise.all([
      topics.findById(id.data),
      topics.countLinkedIndicators(id.data),
    ]);

    if (!topic) {
      response.status(404).json({ error: 'not_found' });
      return;
    }

    response
      .status(200)
      .json({ ...toDetail(topic), linkedIndicatorCount } satisfies TopicAdminDetailWithLinkCount);
  });

  router.put('/api/internal/topics/:id', requireManager, async (request, response) => {
    const id = topicIdSchema.safeParse(request.params.id);

    if (!id.success) {
      response.status(400).json({ error: 'invalid_id' });
      return;
    }

    const versioned = editVersionedSchema.safeParse(request.body);

    if (!versioned.success) {
      response.status(400).json({ error: 'invalid_version' });
      return;
    }

    // Validated for the same reason as the create above.
    const submission = topicUpdateSchema.safeParse(request.body);

    if (!submission.success) {
      response.status(400).json({
        error: 'validation_failed',
        fieldErrors: toFieldErrors(submission.error, topicFieldSchema),
      });
      return;
    }

    const result = await topics.update(
      id.data,
      withSlug(submission.data),
      requireApiActor(request, response),
      { version: versioned.data.version, versionOf: topicVersion },
    );

    if (!result.ok) {
      if (result.reason === 'not_found') {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      if (result.reason === 'changed') {
        response.status(409).json({ error: 'changed', version: result.version });
        return;
      }

      response.status(409).json(SLUG_TAKEN);
      return;
    }

    request.log.info({ topicId: result.topic.id, changed: result.changed }, 'Topic updated');
    response.status(200).json({ changed: result.changed, topic: toWritten(result.topic) });
  });

  router.delete('/api/internal/topics/:id', requireManager, async (request, response) => {
    const id = topicIdSchema.safeParse(request.params.id);

    if (!id.success) {
      response.status(400).json({ error: 'invalid_id' });
      return;
    }

    const result = await topics.delete(id.data, requireApiActor(request, response));

    if (!result.ok) {
      if (result.reason === 'in_use') {
        response.status(409).json({ error: 'in_use' } satisfies TopicDeleteError);
        return;
      }

      response.status(404).json({ error: 'not_found' });
      return;
    }

    request.log.info({ topicId: id.data }, 'Topic deleted');
    response.status(204).end();
  });

  return router;
}
