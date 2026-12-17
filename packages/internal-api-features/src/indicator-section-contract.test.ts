import { z } from '@fphd/config/zod';
import { describe, expect, it } from 'vitest';
import { agesSection } from './indicator-ages-contract.ts';
import { definitionAndRationaleSection as section } from './indicator-definition-and-rationale-contract.ts';
import {
  ANSWER_NOT_READ,
  indicatorSectionErrorSchema,
  requireDetails,
  toFieldErrors,
  yesNoSchema,
} from './indicator-section-contract.ts';

describe('textSection', () => {
  it('gives an unanswered field to the form as empty text', () => {
    expect(section.formValues({ definition: 'A definition', rationale: null })).toEqual({
      definition: 'A definition',
      rationale: '',
    });
  });
});

describe('requireDetails', () => {
  const schema = requireDetails(
    z.object({
      answer: yesNoSchema('Select an answer'),
      detail: z.string().trim(),
      other: z.string().min(1, 'Enter the other'),
    }),
    [{ answer: 'answer', detail: 'detail', detailRequired: 'Enter the detail' }],
  );

  function issues(body: object) {
    return schema.safeParse(body).error?.issues.map(({ path, message }) => [path, message]);
  }

  it.each(['no', 'yes'])('accepts details beside %s', (answer) => {
    expect(issues({ answer, detail: 'A detail', other: 'x' })).toBeUndefined();
  });

  it('accepts no details beside a no', () => {
    expect(issues({ answer: 'no', detail: '', other: 'x' })).toBeUndefined();
  });

  it('refuses a yes with blank details', () => {
    expect(issues({ answer: 'yes', detail: '  ', other: 'x' })).toEqual([
      [['detail'], 'Enter the detail'],
    ]);
  });

  it('refuses the details beside the other refusals', () => {
    expect(issues({ answer: 'yes', detail: '', other: '' })).toEqual([
      [['other'], 'Enter the other'],
      [['detail'], 'Enter the detail'],
    ]);
  });

  describe('with details under each answer', () => {
    const eachAnswer = requireDetails(
      z.object({
        answer: yesNoSchema('Select an answer'),
        detail: z.string().trim(),
        reason: z.string().trim(),
      }),
      [
        { answer: 'answer', detail: 'detail', detailRequired: 'Enter the detail' },
        { answer: 'answer', detail: 'reason', detailRequired: 'Enter the reason', onAnswer: 'no' },
      ],
    );

    function eachAnswerIssues(body: object) {
      return eachAnswer.safeParse(body).error?.issues.map(({ path, message }) => [path, message]);
    }

    it.each([
      ['yes', 'detail', 'Enter the detail'],
      ['no', 'reason', 'Enter the reason'],
    ])('refuses a %s with blank %s alone', (answer, field, message) => {
      expect(eachAnswerIssues({ answer, detail: ' ', reason: '' })).toEqual([[[field], message]]);
    });

    it('accepts each answer with its own details only', () => {
      expect(eachAnswerIssues({ answer: 'yes', detail: 'A detail', reason: '' })).toBeUndefined();
      expect(eachAnswerIssues({ answer: 'no', detail: '', reason: 'A reason' })).toBeUndefined();
    });
  });

  it('refuses the details beside an unanswered question', () => {
    const twoQuestions = requireDetails(
      z.object({
        answer: yesNoSchema('Select an answer'),
        detail: z.string().trim(),
        second: yesNoSchema('Select a second answer'),
        secondDetail: z.string().trim(),
      }),
      [
        { answer: 'answer', detail: 'detail', detailRequired: 'Enter the detail' },
        { answer: 'second', detail: 'secondDetail', detailRequired: 'Enter the second detail' },
      ],
    );
    const result = twoQuestions.safeParse({
      answer: 'yes',
      detail: '',
      second: '',
      secondDetail: '',
    });

    expect(result.error?.issues.map(({ path, message }) => [path, message])).toEqual([
      [['second'], 'Select a second answer'],
      [['detail'], 'Enter the detail'],
    ]);
  });
});

describe('yesNoSchema', () => {
  it.each(['yes', 'no'])('accepts %s', (answer) => {
    expect(yesNoSchema('Select an answer').parse(answer)).toBe(answer);
  });

  it.each(['', 'not-applicable', true])('refuses %o with its message', (answer) => {
    expect(yesNoSchema('Select an answer').safeParse(answer).error?.issues[0]?.message).toBe(
      'Select an answer',
    );
  });
});

describe('toFieldErrors', () => {
  // A blank name is both too short and has no letters, so it breaks two rules.
  const formSchema = z.object({
    title: z.string().min(1, 'Enter a name').regex(/\S/, 'Enter a name with letters in it'),
    description: z.string().min(1, 'Enter a description'),
  });
  const formFields = z.enum(['title', 'description']);

  function formErrors(submission: unknown) {
    const result = formSchema.safeParse(submission);
    if (result.success) throw new Error('expected the submission to be refused');
    return toFieldErrors(result.error, formFields);
  }

  it('reports one message per field, in the order the schema states them', () => {
    expect(formErrors({ title: 'A', description: '' })).toEqual({
      description: 'Enter a description',
    });
    expect(formErrors({ title: ' ', description: '' })).toEqual({
      title: 'Enter a name with letters in it',
      description: 'Enter a description',
    });
  });

  it('keeps the first message when a value breaks two rules', () => {
    expect(formErrors({ title: '', description: 'About it.' })).toEqual({
      title: 'Enter a name',
    });
  });

  it('drops an issue on a field the form does not show', () => {
    const result = formSchema.safeParse({ title: '', description: 'A.' });
    if (result.success) throw new Error('expected the submission to be refused');
    const [reported] = result.error.issues;
    if (reported === undefined) throw new Error('expected an issue to copy');
    result.error.issues.push({ ...reported, path: ['unknown'] });

    expect(toFieldErrors(result.error, formFields)).toEqual({ title: 'Enter a name' });
  });

  it('gives a written message to an answer that is missing or of the wrong type', () => {
    expect(formErrors({ title: 108, description: ['About it.'] })).toEqual({
      title: ANSWER_NOT_READ,
      description: ANSWER_NOT_READ,
    });
  });

  it('keeps the message a schema gives for an answer of the wrong type', () => {
    const result = z
      .object({ sexes: z.array(z.string(), { error: 'Select sexes' }) })
      .safeParse({});
    if (result.success) throw new Error('expected the submission to be refused');

    expect(toFieldErrors(result.error, z.enum(['sexes']))).toEqual({ sexes: 'Select sexes' });
  });

  it("names a list item's field where the keys name it, and the list where they do not", () => {
    const schema = z.object({
      items: z.array(z.object({ name: z.string().min(1, 'Enter a name') })),
    });
    const result = schema.safeParse({ items: [{ name: 'A' }, { name: '' }] });
    if (result.success) throw new Error('expected the submission to be refused');
    const itemKeys = z.templateLiteral(['items[', z.number().int(), '].name']);

    expect(toFieldErrors(result.error, itemKeys)).toEqual({ 'items[1].name': 'Enter a name' });
    expect(toFieldErrors(result.error, z.enum(['items']))).toEqual({ items: 'Enter a name' });
  });
});

describe('indicatorSectionErrorSchema', () => {
  it("accepts a refusal of a list item's field from a section that names them", () => {
    const fieldErrors = { 'ageRanges[1].lowerLimit': 'Enter the lower limit of range 2' };

    expect(
      indicatorSectionErrorSchema(agesSection).safeParse({
        error: 'validation_failed',
        fieldErrors,
      }).success,
    ).toBe(true);
    expect(
      indicatorSectionErrorSchema(section).safeParse({
        error: 'validation_failed',
        fieldErrors,
      }).success,
    ).toBe(false);
  });
});
