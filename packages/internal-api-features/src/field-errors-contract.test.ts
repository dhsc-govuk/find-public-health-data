import { z } from '@fphd/config/zod';
import { describe, expect, it } from 'vitest';

import { ANSWER_NOT_READ, toFieldErrors } from './field-errors-contract.ts';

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
