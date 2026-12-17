import type { ErrorRequestHandler, Express } from 'express';

// body-parser's error types for a body it refused before any route saw it.
const bodyErrors = new Map([
  ['entity.parse.failed', { status: 400, error: 'invalid_json' }],
  ['entity.too.large', { status: 413, error: 'payload_too_large' }],
]);

// body-parser sets the status with the type, so an error carrying only the type is not one of its own.
function bodyErrorOf(error: unknown): { status: number; error: string } | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if (!('type' in error) || typeof error.type !== 'string') return undefined;

  const bodyError = bodyErrors.get(error.type);

  return 'status' in error && error.status === bodyError?.status ? bodyError : undefined;
}

const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const bodyError = bodyErrorOf(error);

  if (bodyError !== undefined) {
    response.status(bodyError.status).json({ error: bodyError.error });
    return;
  }

  // pino-http attaches `res.err` to the request line, so the failure joins on `req.id`.
  response.err = error instanceof Error ? error : new Error(String(error));
  response.status(500).json({ error: 'internal_error' });
};

/** Last in the chain: a miss is a JSON 404, and a thrown error a JSON 500 the request line logs. */
export function addFallbackHandlers(app: Express) {
  app.use((_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });

  app.use(handleError);
}
