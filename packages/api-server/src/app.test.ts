import { request } from '@fphd/express/testing';
import { createLogger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import { describe, expect, it } from 'vitest';

import { createApiApp } from './app.ts';
import { addFallbackHandlers } from './fallback-handlers.ts';

const logger = createLogger({ name: 'test-api', level: 'silent' });

describe('API server', () => {
  // The probes themselves are `@fphd/express`'s; this only asserts an API app is built on it,
  // and passes its own name through.
  it('serves the shared probes under its own service name', async () => {
    const app = createApiApp({ logger, serviceName: 'test-api' });

    const live = await request(app).get('/livez');
    const ready = await request(app).get('/readyz');

    expect(live.status).toBe(200);
    expect(ready.status).toBe(200);
    expect(live.body).toEqual({ status: 'ok', service: 'test-api' });
  });

  it('sends the security headers that apply to a JSON response too', async () => {
    const app = createApiApp({ logger, serviceName: 'test-api' });

    const response = await request(app).get('/api');

    expect(response.headers['strict-transport-security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sends the Cache-Control it was given, and none without one', async () => {
    const noStore = createApiApp({ logger, serviceName: 'test-api', cacheControl: 'no-store' });
    const plain = createApiApp({ logger, serviceName: 'test-api' });

    const withHeader = await request(noStore).get('/api');
    const withoutHeader = await request(plain).get('/api');

    expect(withHeader.headers['cache-control']).toBe('no-store');
    expect(withoutHeader.headers['cache-control']).toBeUndefined();
  });

  it('serves only the shared public route table', async () => {
    const app = createApiApp({ logger, serviceName: 'test-api' });
    addFallbackHandlers(app);

    const publicResponse = await request(app).get('/api');
    const internalResponse = await request(app).get('/api/internal');

    expect(publicResponse.status).toBe(200);
    expect(internalResponse.status).toBe(404);
  });

  // The line's shape is `@fphd/express`'s; this asserts an API app writes one at all, under its
  // own name.
  describe('compression', () => {
    // Over the middleware's 1 KB threshold, with a Content-Length known before it is sent.
    const large = { items: Array.from({ length: 200 }, (_, index) => `item ${index}`) };

    function appWith(compress?: boolean) {
      const app = createApiApp({
        logger,
        serviceName: 'test-api',
        ...(compress === undefined ? {} : { compress }),
      });
      app.get('/api/large', (_request, response) => {
        response.json(large);
      });
      app.get('/api/small', (_request, response) => {
        response.json({ ok: true });
      });
      return app;
    }

    it.each([
      ['br', 'gzip, deflate, br'],
      ['gzip', 'gzip, deflate'],
    ])('sends a large response with %s to a client that accepts it', async (encoding, accepted) => {
      const response = await request(appWith(true))
        .get('/api/large')
        .set('Accept-Encoding', accepted);

      expect(response.headers['content-encoding']).toBe(encoding);
      expect(response.headers.vary).toBe('Accept-Encoding');
      expect(response.body).toEqual(large);
    });

    it('sends a response under 1 KB uncompressed', async () => {
      const response = await request(appWith(true)).get('/api/small').set('Accept-Encoding', 'br');

      expect(response.headers['content-encoding']).toBeUndefined();
    });

    it('sends every response uncompressed unless asked to compress', async () => {
      const response = await request(appWith()).get('/api/large').set('Accept-Encoding', 'br');

      expect(response.headers['content-encoding']).toBeUndefined();
      expect(response.headers.vary).toBeUndefined();
    });
  });

  it('logs each request through the logger it was given', async () => {
    const { logger, lines } = createCapturingLogger('test-api');
    const app = createApiApp({ logger, serviceName: 'test-api' });
    addFallbackHandlers(app);

    await request(app).get('/api');
    await request(app).get('/api/nowhere');
    await request(app).get('/livez');
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ name: 'test-api', req: { method: 'GET', url: '/api' } });
    expect(lines[1]).toMatchObject({ res: { statusCode: 404 } });
  });

  it('logs a call under the id the web app forwarded', async () => {
    const { logger, lines } = createCapturingLogger('test-api');
    const app = createApiApp({ logger, serviceName: 'test-api' });

    await request(app).get('/api').set('X-Fphd-Request-Id', '019924a1-2c40-7000-8000-000000000001');
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines[0]).toMatchObject({ req: { id: '019924a1-2c40-7000-8000-000000000001' } });
  });

  describe('with a route that raises its own body limit', () => {
    function createApp() {
      const app = createApiApp({
        logger,
        serviceName: 'test-api',
        bodyLimits: [{ path: '/api/things/:id/notes', limit: '300kb' }],
      });
      app.post(['/api/things/:id/notes', '/api/things/:id/other'], (request, response) => {
        response.status(200).json({ length: String(request.body.name).length });
      });
      addFallbackHandlers(app);
      return app;
    }

    it('reads a body over the default limit on that route', async () => {
      const response = await request(createApp())
        .post('/api/things/1/notes')
        .send({ name: 'x'.repeat(200_000) });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ length: 200_000 });
    });

    it('refuses a body over its own limit there', async () => {
      const response = await request(createApp())
        .post('/api/things/1/notes')
        .send({ name: 'x'.repeat(400_000) });

      expect(response.status).toBe(413);
      expect(response.body).toEqual({ error: 'payload_too_large' });
    });

    it('keeps the default limit on every other route', async () => {
      const response = await request(createApp())
        .post('/api/things/1/other')
        .send({ name: 'x'.repeat(200_000) });

      expect(response.status).toBe(413);
    });
  });

  describe('with basic auth', () => {
    const app = createApiApp({
      logger,
      serviceName: 'test-api',
      basicAuth: { username: 'tester', password: 'lantern' },
    });

    it('refuses a request without the credentials', async () => {
      const response = await request(app).get('/api');

      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toMatch(/^Basic /);
    });

    it('answers a request with the credentials', async () => {
      const response = await request(app).get('/api').auth('tester', 'lantern');

      expect(response.status).toBe(200);
    });

    it('leaves the probes open', async () => {
      expect((await request(app).get('/livez')).status).toBe(200);
      expect((await request(app).get('/readyz')).status).toBe(200);
    });
  });
});
