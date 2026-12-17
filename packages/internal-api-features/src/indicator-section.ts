import { type RequestAuthenticator, requireApiActor, requireApiSession } from '@fphd/api-server';
import { canEditIndicator, type IndicatorAccess, type SessionUser } from '@fphd/auth/permissions';
import { type Response, Router } from 'express';

import { type IndicatorTaskKey, indicatorSectionFieldErrors } from './contract.ts';
import { editVersion } from './edit-version.ts';
import { guardedIndicator, requireIndicatorAccess } from './indicator-access.ts';
import type {
  IndicatorDraft,
  IndicatorDraftAttributes,
  IndicatorDraftStateRow,
} from './indicator-draft-repository.ts';
import {
  type DetailedQuestion,
  type IndicatorSection,
  type IndicatorSectionFields,
  indicatorSectionSaveSchema,
} from './indicator-section-contract.ts';
import type { IndicatorDraftLists } from './indicator-version-lists-repository.ts';
import type { InternalIndicatorRepository } from './repositories.ts';

/** The draft columns a section writes: never the name, whose slug is the name page's concern. */
type IndicatorSectionAttributes = Omit<IndicatorDraftAttributes, 'name'>;

/** The draft as the sections read it: all but its identity, name and audit trail. */
export type IndicatorSectionDraft = Omit<
  IndicatorDraft,
  | 'createdAt'
  | 'createdBy'
  | 'id'
  | 'indicatorId'
  | 'isLocked'
  | 'name'
  | 'publishedAt'
  | 'slug'
  | 'status'
  | 'updatedAt'
  | 'updatedBy'
>;

/**
 * How a section's answers map onto the draft's columns and lists, in both directions. The
 * answers are each field's text, or null, unless the section says otherwise.
 */
export interface IndicatorSectionColumns<
  Field extends string,
  Values,
  Answers = Record<Field, string | null>,
> {
  fromDraft(draft: IndicatorSectionDraft): Answers;
  toAttributes(values: Values): IndicatorSectionAttributes;
  /** For a section that also writes lists; one it returns replaces the draft's. */
  toLists?(values: Values): IndicatorDraftLists;
}

/** The draft's text columns, which a field of the same name reads and writes as it is. */
type TextColumn = {
  [Column in keyof IndicatorSectionDraft]: IndicatorSectionDraft[Column] extends string | null
    ? Column
    : never;
}[keyof IndicatorSectionDraft];

/** For a section whose every field is the draft column of the same name. */
export function sameNamedColumns<
  Field extends TextColumn,
  Values extends IndicatorSectionAttributes,
>(fields: IndicatorSectionFields<Field>): IndicatorSectionColumns<Field, Values> {
  return {
    fromDraft: (draft) =>
      Object.fromEntries(fields.options.map((field) => [field, draft[field]])) as Record<
        Field,
        string | null
      >,
    toAttributes: (values) => values,
  };
}

/** The draft's yes/no columns, which a form answers "yes" or "no". */
type BooleanColumn = {
  [Column in keyof IndicatorSectionDraft]: IndicatorSectionDraft[Column] extends boolean | null
    ? Column
    : never;
}[keyof IndicatorSectionDraft];

/** A stored yes/no as the form answers it. */
export function yesNoAnswer(answer: boolean | null): 'yes' | 'no' | null {
  if (answer === null) return null;
  return answer ? 'yes' : 'no';
}

/** A detail is kept beside the answer that asks for it alone, whatever the form sent. */
export function detailOf(
  answer: string,
  detail: string,
  onAnswer: 'yes' | 'no' = 'yes',
): string | null {
  return answer === onAnswer ? detail : null;
}

/** Nothing, or a property naming the yes/no columns no question answers, which fails the call. */
type Asks<Unasked extends string> = [Unasked] extends [never]
  ? unknown
  : { yesNoWithoutQuestion: Unasked };

/** Columns that read only their own fields, so a query may select those alone. */
export type OwnFieldColumns<Field extends keyof IndicatorSectionDraft, Values> = Omit<
  IndicatorSectionColumns<Field, Values>,
  'fromDraft'
> & {
  fromDraft(draft: Pick<IndicatorSectionDraft, Field>): Record<Field, string | null>;
};

/**
 * For a section whose every field is the draft column of the same name: text as it is, and
 * each yes/no question stored as a boolean, its details kept beside the answer that asks for
 * them alone. The questions are the ones the section's schema requires details for; a yes/no
 * column no question names does not compile.
 */
export function yesNoDetailColumns<
  Field extends TextColumn | BooleanColumn,
  Values extends Record<Field, string>,
  Question extends DetailedQuestion<Field & BooleanColumn, Field & TextColumn>,
>(
  section: IndicatorSection<Field, Values>,
  questions: readonly Question[] & Asks<Exclude<Extract<Field, BooleanColumn>, Question['answer']>>,
): OwnFieldColumns<Field, Values> {
  const answers = new Set<Field>(questions.map(({ answer }) => answer));
  const isAnswer = (field: Field): field is Question['answer'] => answers.has(field);
  const questionOf = new Map<Field, Question>(
    questions.map((question) => [question.detail, question]),
  );

  return {
    fromDraft: (draft) =>
      Object.fromEntries(
        section.fields.options.map((field) => [
          field,
          isAnswer(field) ? yesNoAnswer(draft[field]) : draft[field],
        ]),
      ) as Record<Field, string | null>,
    toAttributes: (values) =>
      Object.fromEntries(
        section.fields.options.map((field) => {
          const question = questionOf.get(field);

          if (isAnswer(field)) return [field, values[field] === 'yes'];
          return [
            field,
            question
              ? detailOf(values[question.answer], values[field], question.onAnswer)
              : values[field],
          ];
        }),
      ) as IndicatorSectionAttributes,
  };
}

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
export function indicatorSectionRouter<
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
    let judgedDraft: IndicatorSectionDraft | undefined;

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
      judgedDraft = row.draft;
    }

    // Async, because a section's API-side schema may check an answer against a lookup.
    const submission = await judgedBy.schema.safeParseAsync(save.data.answers);

    if (!submission.success) {
      // A locked draft refuses every save, so a refused answer is not what to report.
      if ((await indicators.findById(id))?.draftLocked) {
        response.status(409).json({ error: 'locked' });
        return;
      }

      // A section judged against the draft may refuse a form shown before the section changed,
      // such as one that keeps an earlier research link since removed. The form is out of date,
      // so the publisher is told the section changed, as a valid save from it would be.
      if (judgedDraft !== undefined && versionOf(judgedDraft) !== save.data.version) {
        response.status(409).json({ error: 'changed', version: versionOf(judgedDraft) });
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
