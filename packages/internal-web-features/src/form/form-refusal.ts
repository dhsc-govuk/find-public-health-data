import type { FormValues } from './form-values.ts';

/** Shown when the API refused a submission without naming a field the form could mark. */
export const FORM_NOT_SAVED = 'Your answers could not be saved. Try again.';

/** Why a submission was refused: a message for each field at fault, or one for the whole form. */
export interface FormRefusal<Field extends string> {
  fieldErrors: Partial<Record<Field, string>>;
  formError?: string | undefined;
}

/**
 * A rejected submission: the form as it was sent, and the errors. A `changed` error also
 * includes the answers' current version, which the page's next save sends.
 */
export interface FormFailure<Field extends string, Values = FormValues<Field>>
  extends FormRefusal<Field> {
  values: Values;
  version?: string;
}

/** The API's refusal as the form shows it, so a refusal never re-renders the page unexplained. */
export function formRefusal<Field extends string>(refusal: {
  error: string;
  fieldErrors?: Partial<Record<Field, string>> | undefined;
}): FormRefusal<Field> {
  const fieldErrors = refusal.fieldErrors ?? {};

  return Object.keys(fieldErrors).length > 0
    ? { fieldErrors }
    : { fieldErrors, formError: FORM_NOT_SAVED };
}
