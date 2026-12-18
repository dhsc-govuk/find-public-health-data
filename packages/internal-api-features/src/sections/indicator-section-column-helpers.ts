import type { IndicatorDraft, IndicatorDraftAttributes } from '../indicator-draft-repository.ts';
import type { IndicatorDraftLists } from '../indicator-version-lists-repository.ts';
import type {
  DetailedQuestion,
  IndicatorSection,
  IndicatorSectionFields,
} from './indicator-section-contract.ts';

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
