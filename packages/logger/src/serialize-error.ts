import { type SerializedError, stdSerializers } from 'pino';

interface QueryError extends Error {
  query: string;
  params: unknown[];
}

/** Drizzle's error for a failed query; matched by shape, so the browser bundle needs no Drizzle. */
function isQueryError(value: unknown): value is QueryError {
  return (
    value instanceof Error &&
    'query' in value &&
    typeof value.query === 'string' &&
    'params' in value &&
    Array.isArray(value.params)
  );
}

// pino's own test for an error.
function isErrorLike(value: unknown): value is { message: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    typeof value.message === 'string'
  );
}

/** The failed queries an error leads to through its cause, AggregateError errors and fields. */
function queryErrorsIn(error: unknown): QueryError[] {
  const found: QueryError[] = [];
  const seen = new Set<unknown>();
  const pending = [error];

  while (pending.length > 0) {
    const value = pending.pop();

    if (!isErrorLike(value) || seen.has(value)) continue;
    seen.add(value);

    if (isQueryError(value)) found.push(value);
    pending.push(
      'cause' in value ? value.cause : undefined,
      ...('errors' in value && Array.isArray(value.errors) ? value.errors : []),
      ...Object.values(value),
    );
  }

  return found;
}

// Longest first, so a message that is a prefix of another can't leave the other's tail behind.
function scrubberFor(queries: readonly QueryError[]): (text: string) => string {
  const messages = queries
    .map(({ message }) => message)
    .filter((message) => message !== '')
    .toSorted((a, b) => b.length - a.length);

  return (text) =>
    messages.reduce((scrubbed, message) => scrubbed.replaceAll(message, 'Failed query'), text);
}

function isSerializedError(value: unknown): value is SerializedError {
  return typeof value === 'object' && value !== null && 'raw' in value && isErrorLike(value.raw);
}

function scrubbed(
  serialized: SerializedError,
  scrub: (text: string) => string,
): Record<string, unknown> {
  const fromQuery = isQueryError(serialized.raw);
  const scrubValue = (value: unknown): unknown => {
    if (typeof value === 'string') return scrub(value);
    if (isSerializedError(value)) return scrubbed(value, scrub);
    // `aggregateErrors`
    if (Array.isArray(value))
      return value.map((item) => (isSerializedError(item) ? scrubbed(item, scrub) : item));
    return value;
  };

  return Object.fromEntries(
    Object.entries(serialized)
      .filter(([key]) => !(fromQuery && key === 'params'))
      .map(([key, value]) => [key, scrubValue(value)]),
  );
}

// pino-http hands a custom serializer pino's serialization of the error, whose `raw` is the error.
function unserialized(input: unknown): unknown {
  return isSerializedError(input) && !(input instanceof Error) ? input.raw : input;
}

/**
 * pino's error serializer, less a failed query's bound parameters: Drizzle puts them in the
 * message, the stack and a field, and for a write they are the request body. A failed query's
 * cause, the Postgres error, becomes a field, for its code, severity and routine.
 */
export function serializeError(input: unknown): unknown {
  const error = unserialized(input);
  const serialized = stdSerializers.err(error as Error);
  const queries = queryErrorsIn(error);

  if (queries.length === 0) return serialized;

  const scrub = scrubberFor(queries);
  const result = scrubbed(serialized, scrub);

  if (!isQueryError(error) || !isErrorLike(error.cause)) return result;

  // The cause's stack is already on the end of the query's.
  const cause = scrubbed(stdSerializers.err(error.cause as Error), scrub);
  return { ...result, cause: { ...cause, stack: undefined } };
}

/** A call's arguments, with the message pino would take from a failed query's error scrubbed. */
export function withMessageScrubbed(args: readonly unknown[]): unknown[] {
  const [first, message, ...rest] = args;

  if (message !== undefined || typeof first !== 'object' || first === null) return [...args];

  // pino takes the message from the error only when the call and its object give none.
  const error =
    first instanceof Error
      ? first
      : 'msg' in first && first.msg !== undefined
        ? undefined
        : 'err' in first
          ? first.err
          : undefined;

  if (!isErrorLike(error)) return [...args];

  const queries = queryErrorsIn(error);

  return queries.length === 0 ? [...args] : [first, scrubberFor(queries)(error.message), ...rest];
}
