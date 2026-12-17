import { type RequestAuthenticator, requireApiActor, requireApiSession } from '@fphd/api-server';
import { canEditIndicator, type IndicatorAccess, type SessionUser } from '@fphd/auth/permissions';
import { type Response, Router } from 'express';

import { type IndicatorTaskKey, indicatorSectionFieldErrors } from '../contract.ts';
import { editVersion } from '../edit-version.ts';
import { guardedIndicator, requireIndicatorAccess } from '../indicator-access.ts';
import type { IndicatorDraft, IndicatorDraftStateRow } from '../indicator-draft-repository.ts';
import type { InternalIndicatorRepository } from '../repositories.ts';
import type {
  IndicatorSectionColumns,
  IndicatorSectionDraft,
} from './indicator-section-column-helpers.ts';
import { type IndicatorSection, indicatorSectionSaveSchema } from './indicator-section-contract.ts';

/** The draft's state once it is known to have a draft. */
type DraftState = IndicatorDraftStateRow & { draft: IndicatorDraft };

/**
 * For a section whose questions depend on the draft's answer to another section, as the
 * calculation's depend on the value type, or on who is answering, as the QA check's do. The GET
 * returns `contextOf` beside the answers, so the page can ask the right questions. The PUT reads
 * the draft as it is saved, works out the context from it, the signed-in user and the indicator's
 * access as its guard read it, and judges the answers with `sectionFor` that context and draft.
 * Nothing in the context comes from the form.
 */
export interface IndicatorSectionDraftContext<
  Context extends object,
  Field extends string,
  Values,
  Input,
  ErrorField extends string,
  Answers,
> {
  contextOf(state: DraftState, user: SessionUser, indicator: IndicatorAccess): Context;
  sectionFor(
    context: Context,
    state: DraftState,
  ): IndicatorSection<Field, Values, Input, ErrorField, Answers>;
}

/** The path of a section's GET and PUT, such as `/api/internal/indicators/:id/justifications`. */
export function indicatorSectionPath(key: IndicatorTaskKey): string {
  return `/api/internal/indicators/:id/${key}`;
}

/**
 * GET and PUT `/api/internal/indicators/:id/<key>` for one section of a draft.
 *
 * Both return the section's answers and a version of them. A PUT sends back the version its
 * form was shown. If the section has changed since, the PUT is rejected with 409 `changed`, so
 * nobody overwrites an edit they haven't seen. Changes to other sections don't count. A PUT
 * saves all its answers or, if any is invalid, none.
 *
 * Other errors:
 * - 404 `no_draft`: the indicator exists but has no draft. A published indicator needs a
 *   draft opened before its sections can be edited.
 * - 404 `not_found`: the indicator doesn't exist.
 * - 409 `locked`: the draft is locked for review.
 *
 * A section given a `draftContext` also returns that context from both, and its PUT reads the
 * draft before judging the answers.
 */
export function createIndicatorSectionRouter<
  Field extends string,
  Values,
  Input,
  ErrorField extends string,
  Answers,
  Context extends object = object,
>(
  indicators: InternalIndicatorRepository,
  session: RequestAuthenticator,
  section: IndicatorSection<Field, Values, Input, ErrorField, Answers>,
  columns: IndicatorSectionColumns<Field, Values, Answers>,
  draftContext?: IndicatorSectionDraftContext<Context, Field, Values, Input, ErrorField, Answers>,
): Router {
  const router = Router();
  const requireEditor = requireIndicatorAccess(session, indicators, canEditIndicator);
  const path = indicatorSectionPath(section.key);
  const versionOf = (draft: IndicatorSectionDraft) => editVersion(columns.fromDraft(draft));
  const withVersion = (state: DraftState, response: Response) => ({
    ...draftContext?.contextOf(
      state,
      requireApiSession(response),
      guardedIndicator(response).access,
    ),
    answers: columns.fromDraft(state.draft),
    version: versionOf(state.draft),
  });

  router.get(path, requireEditor, async (_request, response) => {
    const { id } = guardedIndicator(response);

    const row = await indicators.findDraftState(id);

    if (!row?.draft) {
      response.status(404).json({ error: row ? 'no_draft' : 'not_found' });
      return;
    }

    if (row.draft.isLocked) {
      response.status(409).json({ error: 'locked' });
      return;
    }

    response.status(200).json(withVersion({ ...row, draft: row.draft }, response));
  });

  router.put(path, requireEditor, async (request, response) => {
    const { id, access } = guardedIndicator(response);

    const save = indicatorSectionSaveSchema.safeParse(request.body);

    if (!save.success) {
      response.status(400).json({ error: 'invalid_version' });
      return;
    }

    const actor = requireApiActor(request, response);
    let judgedBy = section;

    if (draftContext !== undefined) {
      const row = await indicators.findDraftState(id);

      if (!row?.draft) {
        response.status(404).json({ error: row ? 'no_draft' : 'not_found' });
        return;
      }
      const state = { ...row, draft: row.draft };
      judgedBy = draftContext.sectionFor(
        draftContext.contextOf(state, requireApiSession(response), access),
        state,
      );
    }

    // Async, because a section's API-side schema may check an answer against a lookup.
    const submission = await judgedBy.schema.safeParseAsync(save.data.answers);

    if (!submission.success) {
      // A locked draft refuses every save, so a refused answer is not what to report.
      if ((await indicators.findById(id))?.draftLocked) {
        response.status(409).json({ error: 'locked' });
        return;
      }

      response.status(400).json({
        error: 'validation_failed',
        fieldErrors: indicatorSectionFieldErrors(judgedBy, submission.error),
      });
      return;
    }

    const attributes = columns.toAttributes(submission.data);
    const lists = columns.toLists?.(submission.data) ?? {};
    const result = await indicators.updateDraft(id, section.key, attributes, lists, actor, {
      version: save.data.version,
      versionOf,
    });

    if (!result.ok && result.reason === 'locked') {
      response.status(409).json({ error: 'locked' });
      return;
    }

    if (!result.ok && result.reason === 'changed') {
      response.status(409).json({ error: 'changed', version: result.version });
      return;
    }

    // With no name in the write there is no slug to collide on, so this refusal means no draft.
    if (!result.ok) {
      response.status(404).json({ error: 'no_draft' });
      return;
    }

    const row = await indicators.findDraftState(id);

    if (!row?.draft) throw new Error('the draft just saved could not be read back');

    request.log.info(
      { indicatorId: row.id, shortId: row.shortId, section: section.key },
      'Indicator section saved',
    );
    response.status(200).json(withVersion({ ...row, draft: row.draft }, response));
  });

  return router;
}
