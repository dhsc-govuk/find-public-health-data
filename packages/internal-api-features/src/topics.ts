import { type RequestAuthenticator, requireApiActor, requireUser } from '@fphd/api-server';
import { canManage } from '@fphd/auth/permissions';
import { slugify } from '@fphd/utils/slug';
import { Router } from 'express';

import {
  editVersionedSchema,
  SUBTOPIC_NAME_TAKEN,
  type SubtopicAdmin,
  subtopicIdSchema,
  subtopicUpdateSchema,
  TOPIC_CONTENT_FIELDS,
  TOPIC_NAME_TAKEN,
  type TopicAdminDetail,
  type TopicAdminSummary,
  type TopicOverview,
  type TopicStatusError,
  type TopicWritten,
  toFieldErrors,
  topicFieldSchema,
  topicIdSchema,
  topicStatusUpdateSchema,
  topicUpdateSchema,
} from './contract.ts';
import { editVersion } from './edit-version.ts';
import type { InternalTopicRepository } from './repositories.ts';
import type { SubtopicRow } from './subtopic-repository.ts';
import { topicContentVersion } from './topic-content.ts';
import { type TopicRow, type TopicWithEditor, topicStatus } from './topic-repository.ts';

function toSummary(topic: TopicWithEditor): TopicAdminSummary {
  return {
    id: topic.id,
    slug: topic.slug,
    title: topic.title,
    status: topicStatus(topic),
    createdAt: topic.createdAt.toISOString(),
    updatedAt: topic.updatedAt.toISOString(),
    lastEditedBy: topic.lastEditedBy,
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
    status: topicStatus(topic),
    createdAt: topic.createdAt.toISOString(),
    updatedAt: topic.updatedAt.toISOString(),
    version: topicVersion(topic),
  };
}

function toDetail(topic: TopicWithEditor): TopicAdminDetail {
  return { ...toWritten(topic), lastEditedBy: topic.lastEditedBy };
}

/** The version of the sub-topic's name, which a rename must send back. */
function subtopicVersion({ title, slug }: SubtopicRow): string {
  return editVersion({ title, slug });
}

function toSubtopic(subtopic: SubtopicRow): SubtopicAdmin {
  return {
    id: subtopic.id,
    slug: subtopic.slug,
    title: subtopic.title,
    version: subtopicVersion(subtopic),
  };
}

/** The address comes from the name. The form's schema has refused a name that yields none. */
function withSlug<Submission extends { title: string }>(submission: Submission) {
  return { ...submission, slug: slugify(submission.title) };
}

const SLUG_TAKEN = { error: 'slug_taken', fieldErrors: { title: TOPIC_NAME_TAKEN } } as const;

const SUBTOPIC_SLUG_TAKEN = {
  error: 'slug_taken',
  fieldErrors: { title: SUBTOPIC_NAME_TAKEN },
} as const;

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

    const [topic, subtopics, content] = await Promise.all([
      topics.findById(id.data),
      topics.listSubtopics(id.data),
      topics.findContent(id.data),
    ]);

    if (!topic || !content) {
      response.status(404).json({ error: 'not_found' });
      return;
    }

    response.status(200).json({
      ...toDetail(topic),
      subtopics: subtopics.map(toSubtopic),
      pageContent: TOPIC_CONTENT_FIELDS.map((field) => ({
        field,
        text: content[field],
        version: topicContentVersion(content[field]),
      })),
    } satisfies TopicOverview);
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

  router.put('/api/internal/topics/:id/status', requireManager, async (request, response) => {
    const id = topicIdSchema.safeParse(request.params.id);

    if (!id.success) {
      response.status(400).json({ error: 'invalid_id' } satisfies TopicStatusError);
      return;
    }

    const submission = topicStatusUpdateSchema.safeParse(request.body);

    if (!submission.success) {
      response.status(400).json({ error: 'validation_failed' } satisfies TopicStatusError);
      return;
    }

    const result = await topics.changeStatus(
      id.data,
      submission.data.change,
      requireApiActor(request, response),
    );

    if (!result.ok) {
      if (result.reason === 'not_found') {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      response.status(409).json({ error: 'not_allowed' } satisfies TopicStatusError);
      return;
    }

    request.log.info(
      { topicId: id.data, change: submission.data.change, changed: result.changed },
      'Topic status changed',
    );
    response.status(200).json({ changed: result.changed, topic: toWritten(result.topic) });
  });

  router.post('/api/internal/topics/:id/subtopics', requireManager, async (request, response) => {
    const id = topicIdSchema.safeParse(request.params.id);

    if (!id.success) {
      response.status(400).json({ error: 'invalid_id' });
      return;
    }

    const submission = subtopicUpdateSchema.safeParse(request.body);

    if (!submission.success) {
      response.status(400).json({
        error: 'validation_failed',
        fieldErrors: toFieldErrors(submission.error, topicFieldSchema),
      });
      return;
    }

    const result = await topics.createSubtopic(
      id.data,
      withSlug(submission.data),
      requireApiActor(request, response),
    );

    if (!result.ok) {
      if (result.reason === 'not_found') {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      response.status(409).json(SUBTOPIC_SLUG_TAKEN);
      return;
    }

    request.log.info({ topicId: id.data, subtopicId: result.subtopic.id }, 'Sub-topic created');
    response.status(201).json({ subtopic: toSubtopic(result.subtopic) });
  });

  router.put(
    '/api/internal/topics/:id/subtopics/:subtopicId',
    requireManager,
    async (request, response) => {
      const id = topicIdSchema.safeParse(request.params.id);
      const subtopicId = subtopicIdSchema.safeParse(request.params.subtopicId);

      if (!id.success || !subtopicId.success) {
        response.status(400).json({ error: 'invalid_id' });
        return;
      }

      const versioned = editVersionedSchema.safeParse(request.body);

      if (!versioned.success) {
        response.status(400).json({ error: 'invalid_version' });
        return;
      }

      const submission = subtopicUpdateSchema.safeParse(request.body);

      if (!submission.success) {
        response.status(400).json({
          error: 'validation_failed',
          fieldErrors: toFieldErrors(submission.error, topicFieldSchema),
        });
        return;
      }

      const result = await topics.updateSubtopic(
        id.data,
        subtopicId.data,
        withSlug(submission.data),
        requireApiActor(request, response),
        { version: versioned.data.version, versionOf: subtopicVersion },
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

        response.status(409).json(SUBTOPIC_SLUG_TAKEN);
        return;
      }

      request.log.info(
        { topicId: id.data, subtopicId: subtopicId.data, changed: result.changed },
        'Sub-topic updated',
      );
      response.status(200).json({ changed: result.changed, subtopic: toSubtopic(result.subtopic) });
    },
  );

  router.delete(
    '/api/internal/topics/:id/subtopics/:subtopicId',
    requireManager,
    async (request, response) => {
      const id = topicIdSchema.safeParse(request.params.id);
      const subtopicId = subtopicIdSchema.safeParse(request.params.subtopicId);

      if (!id.success || !subtopicId.success) {
        response.status(400).json({ error: 'invalid_id' });
        return;
      }

      const result = await topics.deleteSubtopic(
        id.data,
        subtopicId.data,
        requireApiActor(request, response),
      );

      if (!result.ok) {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      request.log.info({ topicId: id.data, subtopicId: subtopicId.data }, 'Sub-topic deleted');
      response.status(204).end();
    },
  );

  return router;
}
