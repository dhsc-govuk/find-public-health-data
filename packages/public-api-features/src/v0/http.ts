import { createHash } from 'node:crypto';
import { STATUS_CODES } from 'node:http';

import { z } from '@fphd/config/zod';
import { stringify } from 'csv-stringify/sync';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';

import { snakeCase, snakeKeys } from './names.ts';

/** A parameter the API refused, and why, as problem details list them, named as it was sent. */
export interface InvalidParam {
  name: string;
  reason: string;
}

/** An RFC 9457 problem details response, with `error` as the machine-readable code. */
export function sendProblem(
  response: Response,
  status: number,
  error: string,
  detail?: string,
  invalidParams?: readonly InvalidParam[],
): void {
  response
    .status(status)
    .type('application/problem+json')
    .json({
      type: 'about:blank',
      title: STATUS_CODES[status],
      status,
      error,
      ...(detail === undefined ? {} : { detail }),
      ...(invalidParams === undefined ? {} : { invalid_params: invalidParams }),
    });
}

export type Format = 'csv' | 'json';

const MEDIA_TYPES: Record<Format, string> = { csv: 'text/csv', json: 'application/json' };

/**
 * The format `Accept` asks for, from the ones a route offers, or undefined after sending 406.
 * The first offer is the default, so a request with no `Accept`, or `*\/*`, gets it.
 */
export function negotiate<F extends Format>(
  request: Request,
  response: Response,
  offers: readonly F[],
): F | undefined {
  const accepted = request.accepts(offers.map((offer) => MEDIA_TYPES[offer]));
  const format = offers.find((offer) => MEDIA_TYPES[offer] === accepted);

  if (format === undefined) {
    sendProblem(
      response,
      406,
      'not_acceptable',
      `This route returns ${offers.map((offer) => MEDIA_TYPES[offer]).join(' or ')}.`,
    );
  }

  return format;
}

/** A route's query parameters: each one a single string, and no others. */
export type QueryShape = Record<string, z.ZodType<string | undefined>>;

/**
 * The query parsed against a route's parameters, or undefined after sending 400. Parameters are
 * sent in snake_case and read into the shape's camelCase keys. A parameter the route doesn't take
 * is an error rather than ignored, so a typo can't silently widen the result. A parameter given
 * twice is an error too: lists are comma-separated.
 */
export function parseQuery<S extends QueryShape>(
  request: Request,
  response: Response,
  shape: S,
): z.infer<z.ZodObject<S>> | undefined {
  const keys = new Map(Object.keys(shape).map((key) => [snakeCase(key), key]));
  const query: Record<string, unknown> = {};
  const unknown: string[] = [];
  for (const [name, value] of Object.entries(request.query)) {
    const key = keys.get(name);
    if (key === undefined) unknown.push(name);
    else query[key] = value;
  }

  if (unknown.length > 0) {
    sendProblem(
      response,
      400,
      'unknown_parameter',
      `The API has no parameter called ${unknown.map((key) => `\`${key}\``).join(', ')}.`,
      unknown.map((name) => ({ name, reason: 'unknown parameter' })),
    );
    return undefined;
  }

  const result = z.strictObject(shape).safeParse(query);
  if (result.success) return result.data;

  sendInvalid(
    response,
    result.error.issues.map((issue) => ({
      name: String(issue.path[0]),
      reason: Array.isArray(query[String(issue.path[0])]) ? 'given more than once' : issue.message,
    })),
  );
  return undefined;
}

/**
 * 400 for parameters that are each valid but can't be used as given. The names are the camelCase
 * keys of the route's query, and are sent in snake_case.
 */
export function sendInvalid(response: Response, invalidParams: readonly InvalidParam[]): void {
  const named = invalidParams.map(({ name, reason }) => ({ name: snakeCase(name), reason }));
  sendProblem(
    response,
    400,
    'invalid_parameter',
    named.map(({ name, reason }) => `\`${name}\`: ${reason}.`).join(' '),
    named,
  );
}

/** A comma-separated list of values that each match `pattern`. */
export function listParam(pattern: RegExp, description: string) {
  return z
    .string()
    .refine((value) => value.split(',').every((item) => pattern.test(item)), {
      message: `must be ${description}, separated by commas`,
    })
    .optional();
}

/**
 * Search text. An empty or blank `q` has no sensible meaning, so it is refused rather than read
 * as "everything". How it matches is not published, so it can be improved.
 */
export function searchParam(minLength = 1) {
  return z
    .string()
    .min(minLength, `must be at least ${minLength} characters`)
    .max(100, 'must be at most 100 characters')
    .regex(/\S/, 'must not be blank')
    .optional();
}

/** The words of search text, lower-cased, for matching. */
export function searchWords(q: string): string[] {
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Whether every word appears in the text, ignoring case. */
export function matchesWords(words: readonly string[], text: string): boolean {
  const lower = text.toLowerCase();
  return words.every((word) => lower.includes(word));
}

/** The items of a comma-separated list parameter, or undefined if it wasn't given. */
export function listItems(value: string | undefined): string[] | undefined {
  return value === undefined ? undefined : value.split(',');
}

const MAX_AGE_SECONDS = 300;

/**
 * Sets the caching headers and answers a conditional request, returning true after a 304.
 * The ETag changes with the data version and with what was asked for, so it can be checked
 * before any query runs.
 */
export function notModified(
  request: Request,
  response: Response,
  dataVersion: string,
  format: Format,
): boolean {
  const tag = createHash('sha256')
    .update(`${dataVersion}\n${request.originalUrl}\n${format}`)
    .digest('base64url')
    .slice(0, 27);

  // Weak, because the app may send the same answer gzipped, Brotli-compressed or uncompressed, and
  // a strong ETag promises the same bytes. If-None-Match compares ETags weakly, so a 304 still
  // follows.
  response.set('ETag', `W/"${tag}"`);
  response.set('Cache-Control', `public, max-age=${MAX_AGE_SECONDS}`);

  if (!request.fresh) return false;

  response.status(304).end();
  return true;
}

/** The rows a `slug` filter asks for, in their own order. Without the filter, every row. */
export function withSlugs<T extends { slug: string }>(rows: readonly T[], slugs?: string): T[] {
  const wanted = listItems(slugs);
  return wanted === undefined ? [...rows] : rows.filter(({ slug }) => wanted.includes(slug));
}

/** A list item in a CSV cell. A thing in a list is its code or slug. */
function listItemCell(item: unknown): string {
  if (typeof item !== 'object' || item === null) return String(item);
  return String(Reflect.get(item, 'code') ?? Reflect.get(item, 'slug'));
}

/** A row's value at a dotted column path, as a CSV cell. */
function cell(row: object, column: string): string {
  let value: unknown = row;
  for (const key of column.split('.')) {
    value = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  }
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(listItemCell).join(' ');
  return String(value);
}

/** Rows as CSV lines, with each column a JSON field path joined by dots, in snake_case. */
export function csvLines(
  columns: readonly string[],
  rows: readonly object[],
  header: boolean,
): string {
  return stringify(
    rows.map((row) => columns.map((column) => cell(row, column))),
    { header, columns: columns.map(snakeCase), record_delimiter: '\r\n' },
  );
}

/** A JSON response, with its fields in snake_case. */
export function sendJson(response: Response, body: object): void {
  response.json(snakeKeys(body));
}

/**
 * A table in the negotiated format. In JSON, rows go in `data`. In CSV, the columns are the JSON
 * field paths joined with dots, in the order given. Either way, names are in snake_case.
 */
export function sendTable(
  response: Response,
  format: Format,
  columns: readonly string[],
  rows: readonly object[],
): void {
  if (format === 'json') {
    sendJson(response, { data: rows });
    return;
  }

  response.type('text/csv; charset=utf-8').send(csvLines(columns, rows, true));
}

/**
 * Says that every response varies with `Accept`, including a 400 or 406 sent before a route picks a
 * format, so a cache never answers one format's request with another's response.
 */
export const varyOnAccept: RequestHandler = (_request, response, next) => {
  response.vary('Accept');
  next();
};

/** Lets any website call the API, and read the headers a client needs. */
export const cors: RequestHandler = (request, response, next) => {
  response.set('Access-Control-Allow-Origin', '*');
  response.set('Access-Control-Expose-Headers', 'ETag, Link');

  if (request.method !== 'OPTIONS') {
    next();
    return;
  }

  response.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  response.set('Access-Control-Allow-Headers', 'Accept, If-None-Match');
  response.set('Access-Control-Max-Age', '86400');
  response.status(204).end();
};

/** A path under the version that no route answers. */
export const notFound: RequestHandler = (_request, response) => {
  sendProblem(response, 404, 'not_found');
};

/** A thrown error as a 500 problem, with the error on the request's log line. */
export const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  // pino-http attaches `res.err` to the request line, so the failure joins on `req.id`.
  (response as Response & { err?: Error }).err =
    error instanceof Error ? error : new Error(String(error));
  // The ETag and caching headers were set for the answer the route meant to send.
  response.removeHeader('ETag');
  response.set('Cache-Control', 'no-store');
  sendProblem(response, 500, 'internal_error');
};
