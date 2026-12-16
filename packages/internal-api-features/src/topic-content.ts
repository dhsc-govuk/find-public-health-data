import { type RequestAuthenticator, requireApiActor, requireUser } from '@fphd/api-server';
import { canManage } from '@fphd/auth/permissions';
import { Router } from 'express';

import {
  editVersionedSchema,
  type TopicContentUpdateError,
  toFieldErrors,
  topicContentFieldSchema,
  topicContentFormFieldSchema,
  topicContentUpdateSchema,
  topicIdSchema,
} from './contract.ts';
import { editVersion } from './edit-version.ts';
import type { InternalTopicRepository } from './repositories.ts';

/**
 * The version of one field of a topic's page content, which its edit form sends back. It covers
 * that field alone, so an edit to another field, the name or the indicators is no conflict.
 */
export function topicContentVersion(text: string): string {
  return editVersion({ content: text });
}

/**
 * Editing a topic's page content, one field at a time, from its Page content tab. The overview's
 * read in `topics.ts` returns the fields and their versions. Mounted only by `internal-api`.
 */
export function internalTopicContentRouter(
  topics: InternalTopicRepository,
  session: RequestAuthenticator,
): Router {
  const router = Router();
  const requireManager = requireUser(session, canManage);

  router.put(
    '/api/internal/topics/:id/content/:field',
    requireManager,
    async (request, response) => {
      const id = topicIdSchema.safeParse(request.params.id);

      if (!id.success) {
        response.status(400).json({ error: 'invalid_id' } satisfies TopicContentUpdateError);
        return;
      }

      // A topic has no page content field by any other name, so the address names nothing.
      const field = topicContentFieldSchema.safeParse(request.params.field);

      if (!field.success) {
        response.status(404).json({ error: 'not_found' });
        return;
      }

      const versioned = editVersionedSchema.safeParse(request.body);

      if (!versioned.success) {
        response.status(400).json({ error: 'invalid_version' } satisfies TopicContentUpdateError);
        return;
      }

      const submission = topicContentUpdateSchema(field.data).safeParse(request.body);

      if (!submission.success) {
        response.status(400).json({
          error: 'validation_failed',
          fieldErrors: toFieldErrors(submission.error, topicContentFormFieldSchema),
        } satisfies TopicContentUpdateError);
        return;
      }

      const result = await topics.updateContent(
        id.data,
        field.data,
        submission.data.content,
        requireApiActor(request, response),
        { version: versioned.data.version, versionOf: topicContentVersion },
      );

      if (!result.ok) {
        if (result.reason === 'not_found') {
          response.status(404).json({ error: 'not_found' });
          return;
        }

        response
          .status(409)
          .json({ error: 'changed', version: result.version } satisfies TopicContentUpdateError);
        return;
      }

      request.log.info(
        { topicId: id.data, field: field.data, changed: result.changed },
        'Topic page content updated',
      );
      response.status(200).json({ changed: result.changed });
    },
  );

  return router;
}
