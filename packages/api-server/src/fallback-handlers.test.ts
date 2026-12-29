import { request } from '@fphd/express/testing';
import { createCapturingLogger } from '@fphd/logger/testing';
import type { Express } from 'express';
import { describe, expect, it } from 'vitest';

import { createApiApp } from './app.ts';
import { addFallbackHandlers } from './fallback-handlers.ts';

describe('addFallbackHandlers', () => {
  function createLoggingApp(): { app: Express; lines: Record<string, unknown>[] } {
    const { logger, lines } = createCapturingLogger('test-api');
    const app = createApiApp({ logger, serviceName: 'test-api' });

    app.post('/api/echo', (request, response) => {
      response.status(200).json(request.body);
    });
    app.get('/api/broken', async () => {
      throw new Error('The repository failed');
    });
    app.get('/api/borrowed-type', async () => {
      throw Object.assign(new Error('Not from body-parser'), { type: 'entity.parse.failed' });
    });
    addFallbackHandlers(app);

    return { app, lines };
  }

  it('answers a thrown error with a JSON 500 and logs the error on the request line', async () => {
    const { app, lines } = createLoggingApp();

    const response = await request(app).get('/api/broken');
    await new Promise((resolve) => setImmediate(resolve));

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'internal_error' });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 50,
      req: { id: response.get('X-Fphd-Request-Id') },
      err: { message: 'The repository failed' },
    });
  });

  it('refuses a body that is not JSON with a JSON 400', async () => {
    const response = await request(createLoggingApp().app)
      .post('/api/echo')
      .set('Content-Type', 'application/json')
      .send('{"name":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'invalid_json' });
  });

  it('answers a 500 for an error that only shares a body-parser type', async () => {
    const response = await request(createLoggingApp().app).get('/api/borrowed-type');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'internal_error' });
  });

  it('refuses a body over the size limit with a JSON 413', async () => {
    const response = await request(createLoggingApp().app)
      .post('/api/echo')
      .send({ name: 'x'.repeat(200_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: 'payload_too_large' });
  });
});
