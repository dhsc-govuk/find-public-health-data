import { addToRequestLine } from '@fphd/express';
import type { RequestHandler } from 'express';

/** What the request line records about a refused request. */
export interface LoggedRefusal {
  /** The error code the API answered with, such as `validation_failed` or `forbidden`. */
  error: string;
  /** The names of the fields the caller must change, when the answer names any. */
  fields?: string[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The refusal that a 4xx JSON answer describes, for its request line, or undefined for any other
 * answer. Only the error code and the field names are kept. The field messages are left out,
 * because some of them repeat what a publisher typed.
 */
export function refusalOf(statusCode: number, body: unknown): LoggedRefusal | undefined {
  if (statusCode < 400 || statusCode >= 500) return undefined;
  if (!isRecord(body) || typeof body.error !== 'string') return undefined;

  // The internal routes name fields in `fieldErrors`. The public API's problem details list
  // parameters in `invalid_params`, each with a name and the reason it was refused.
  const fields = isRecord(body.fieldErrors)
    ? Object.keys(body.fieldErrors)
    : Array.isArray(body.invalid_params)
      ? body.invalid_params.flatMap((param) =>
          isRecord(param) && typeof param.name === 'string' ? [param.name] : [],
        )
      : [];

  return fields.length === 0 ? { error: body.error } : { error: body.error, fields };
}

/**
 * Adds the error code and refused field names of every 4xx JSON answer to its request line, so a
 * refusal can be told apart from another of the same status. Mounted once, ahead of every route,
 * so no route needs to log its own refusals.
 */
export function refusalLogging(): RequestHandler {
  return (_request, response, next) => {
    const sendJson = response.json.bind(response);

    response.json = (body: unknown) => {
      const refusal = refusalOf(response.statusCode, body);
      if (refusal !== undefined) addToRequestLine(response, { refusal });
      return sendJson(body);
    };
    next();
  };
}
