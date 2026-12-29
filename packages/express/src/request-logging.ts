import type { IncomingMessage, ServerResponse } from 'node:http';

import { type Logger, serializeError } from '@fphd/logger';
import type { RequestHandler } from 'express';
import { pinoHttp, type StdSerializedResults } from 'pino-http';

import { REQUEST_ID_HEADER, readRequestIdHeader, requestId, uuidv7 } from './request-id.ts';

const probePaths = new Set(['/livez', '/readyz']);

function pathOf(url: string | undefined): string {
  return url?.split('?', 1)[0] ?? '';
}

/**
 * Removes query parameters that would let anyone reading the log sign in or identify someone: a sign-in link's
 * `token`, and the authorisation `code` that the identity provider sends to the sign-in callback.
 * Also removes the `error_description` that the identity provider sends to the callback when a
 * sign-in fails, because Entra's can name the person signing in, and a `postcode`, because it can
 * show where the person searching lives.
 */
function withoutSecrets(url: string): string {
  return url.replace(/([?&](?:token|code|error_description|postcode)=)[^&#]*/g, '$1[redacted]');
}

interface ErrorObject {
  err: unknown;
  res: unknown;
  responseTime: number;
}

/**
 * Where a response keeps the fields that handlers add to its request's line, which pino-http
 * writes when the response finishes. A web app's server build bundles its own copy of this
 * package, separate from the copy its host mounts `requestLogging` from. A registered symbol is
 * the same key in both copies, where a module's own WeakMap would not be.
 */
const REQUEST_LINE_FIELDS = Symbol.for('fphd.requestLineFields');

interface WithRequestLineFields {
  [REQUEST_LINE_FIELDS]?: Readonly<Record<string, unknown>>;
}

function requestLineFieldsOf(response: ServerResponse): Readonly<Record<string, unknown>> {
  return (response as WithRequestLineFields)[REQUEST_LINE_FIELDS] ?? {};
}

/** Adds fields to the request's own line, as well as any already added. */
export function addToRequestLine(
  response: ServerResponse,
  fields: Readonly<Record<string, unknown>>,
): void {
  (response as WithRequestLineFields)[REQUEST_LINE_FIELDS] = {
    ...requestLineFieldsOf(response),
    ...fields,
  };
}

function withRequestLineFields<Line extends object>(response: ServerResponse, line: Line) {
  return { ...requestLineFieldsOf(response), ...line };
}

/** Who made a request, as the log records them: the app user id and roles, never a name or email
 * address. */
export interface LoggedUser {
  id: string;
  roles: readonly string[];
}

/** The `user` field that the request line and every later line carry once a request is
 * authenticated. */
export function loggedUserFields(user: LoggedUser): { user: LoggedUser } {
  return { user: { id: user.id, roles: [...user.roles] } };
}

/** Each identified request's logger as it was before, so a second identification replaces the
 * user rather than writing the key twice. */
const unidentifiedLoggers = new WeakMap<IncomingMessage, Logger>();

/**
 * Records who made the request: on its own line, and on every line that its handlers write
 * through `request.log` from here on.
 */
export function identifyRequest(
  request: IncomingMessage,
  response: ServerResponse,
  user: LoggedUser,
): void {
  const fields = loggedUserFields(user);
  addToRequestLine(response, fields);
  // pino-http gives each request its own logger. Its line is written with that logger as it was,
  // so the user reaches the line through addToRequestLine above.
  if (request.log === undefined) return;

  const unidentified = unidentifiedLoggers.get(request) ?? request.log;
  unidentifiedLoggers.set(request, unidentified);
  request.log = unidentified.child(fields);
}

function optional<K extends string>(key: K, value: string | undefined): { [P in K]?: string } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: string });
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Front Door sets X-Azure-Ref; a web app's call to its API stays inside the environment. */
function relayedByFrontDoor(headers: IncomingMessage['headers']): boolean {
  return headers['x-azure-ref'] !== undefined;
}

export interface RequestLoggingOptions {
  /** On for an API, whose callers include its web app: keep the id the web app forwarded, so its
   * line and this one share it, and record whether a web app or an outside client made the
   * request. Off for the web apps themselves: a browser's header is never trusted. A request
   * relayed by Front Door came from outside, not from a web app, so its id is never kept. */
  servesWebApps?: boolean;
}

/** One line per response through the shared logger, so requests filter and aggregate like every
 * other line. Probes are skipped: their traffic would otherwise dominate the log. */
export function requestLogging(
  logger: Logger,
  { servesWebApps = false }: RequestLoggingOptions = {},
): RequestHandler {
  return pinoHttp({
    logger,
    genReqId: (request, response) => {
      const forwarded =
        servesWebApps && !relayedByFrontDoor(request.headers)
          ? readRequestIdHeader(request.headers[REQUEST_ID_HEADER])
          : undefined;
      const id = forwarded ?? uuidv7();
      // Echoed to the caller, so whoever made the request can find its lines.
      response.setHeader(REQUEST_ID_HEADER, id);
      return id;
    },
    autoLogging: { ignore: (request) => probePaths.has(pathOf(request.url)) },
    customLogLevel: (_request, response) => (response.statusCode >= 500 ? 'error' : 'info'),
    // Both the success and the error line carry the fields that handlers gave addToRequestLine.
    customSuccessObject: (_request, response, line: object) =>
      withRequestLineFields(response, line),
    // A 5xx with no error attached gets one invented by pino-http, whose stack points at itself.
    customErrorObject: (_request, response, _error, { err, ...rest }: ErrorObject) =>
      withRequestLineFields(response, response.err === undefined ? rest : { err, ...rest }),
    // No headers (one is the session cookie) and no client address (personal data, and the edge
    // access log already has it). Only the Front Door reference below is kept.
    serializers: {
      req: (request: StdSerializedResults['req']) => ({
        id: request.id,
        method: request.method,
        url: withoutSecrets(request.url),
        // Front Door's reference for the request, the same value its access log records.
        ...optional('azureRef', singleHeader(request.headers['x-azure-ref'])),
        ...(servesWebApps
          ? { source: relayedByFrontDoor(request.headers) ? 'external' : 'web' }
          : {}),
      }),
      res: (response: StdSerializedResults['res']) => ({ statusCode: response.statusCode }),
      // pino-http would otherwise replace the logger's own, which keeps query parameters out.
      err: serializeError,
    },
  });
}

/** A logger with the request id populated, so a request can be traced through every line that
 * uses it. Don't pass a `req` to it: pino writes the key twice and the existing `req.id` is lost. */
export function requestAwareLogger(logger: Logger, request: IncomingMessage): Logger {
  const id = requestId(request);

  return id === undefined ? logger : logger.child({ req: { id } });
}
