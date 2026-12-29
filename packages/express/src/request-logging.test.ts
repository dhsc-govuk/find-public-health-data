import { Writable } from 'node:stream';

import { createLogger } from '@fphd/logger';
import { createCapturingLogger } from '@fphd/logger/testing';
import express from 'express';
import { describe, expect, it } from 'vitest';

import {
  addToRequestLine,
  createBaseApp,
  identifyRequest,
  requestAwareLogger,
  requestLogging,
} from './index.ts';
import { request } from './testing.ts';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function createApp(options?: Parameters<typeof requestLogging>[1]) {
  const { logger, lines } = createCapturingLogger('public-web');
  const app = createBaseApp({ serviceName: 'public-web' });
  app.use(requestLogging(logger, options));
  app.get('/topics', (_request, response) => response.json({}));
  app.get('/broken', (_request, response) => response.status(500).send('no'));
  app.use((_request, response) => response.status(404).send('missing'));

  return { app, lines };
}

async function settled(lines: unknown[]) {
  // The line is written on the response's 'finish' event, after supertest has resolved.
  await new Promise((resolve) => setImmediate(resolve));
  return lines;
}

describe('requestLogging', () => {
  it('writes one line per request, in the shape the rest of the log already has', async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics?page=2');

    expect(await settled(lines)).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 30,
      name: 'public-web',
      req: { method: 'GET', url: '/topics?page=2' },
      res: { statusCode: 200 },
    });
    expect(lines[0]).toHaveProperty('time');
    expect(lines[0]?.responseTime).toBeTypeOf('number');
  });

  it('keeps headers out of the line, since the session cookie travels in one', async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics').set('Cookie', 'session=secret');
    await settled(lines);

    expect(JSON.stringify(lines[0])).not.toContain('secret');
    expect(lines[0]?.req).toEqual({ id: expect.any(String), method: 'GET', url: '/topics' });
    expect(lines[0]?.res).toEqual({ statusCode: 200 });
  });

  it('redacts token query parameters, so a sign-in link in the log cannot be used', async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics?token=eyJ.secret.sig&returnTo=%2F&page=2&token=other');
    await settled(lines);

    expect(JSON.stringify(lines[0])).not.toContain('secret');
    expect(lines[0]?.req).toMatchObject({
      url: '/topics?token=[redacted]&returnTo=%2F&page=2&token=[redacted]',
    });
  });

  it('redacts the authorisation code sent to the sign-in callback', async () => {
    const { app, lines } = createApp();

    await request(app).get(
      '/auth/callback?code=1.secret-code&state=abc&iss=https%3A%2F%2Fexample.com',
    );
    await settled(lines);

    expect(JSON.stringify(lines[0])).not.toContain('secret');
    expect(lines[0]?.req).toMatchObject({
      url: '/auth/callback?code=[redacted]&state=abc&iss=https%3A%2F%2Fexample.com',
    });
  });

  it('redacts a searched postcode', async () => {
    const { app, lines } = createApp();

    await request(app).get('/geography?postcode=TR11+3PX&q=e');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ url: '/geography?postcode=[redacted]&q=e' });
  });

  it("redacts the identity provider's error description, which can name the person", async () => {
    const { app, lines } = createApp();

    await request(app).get(
      '/auth/callback?error=access_denied&error_description=AADSTS50034%3A+jo.bloggs%40example.com&state=abc',
    );
    await settled(lines);

    expect(JSON.stringify(lines[0])).not.toContain('bloggs');
    expect(lines[0]?.req).toMatchObject({
      url: '/auth/callback?error=access_denied&error_description=[redacted]&state=abc',
    });
  });

  it('gives every request its own id', async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics');
    await request(app).get('/topics');
    await settled(lines);

    const ids = lines.map((line) => (line.req as { id: string }).id);
    expect(ids[0]).toMatch(UUID_V7);
    expect(ids[1]).toMatch(UUID_V7);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('returns the id to the caller, so a tester can find their own lines', async () => {
    const { app, lines } = createApp();

    const response = await request(app).get('/topics');
    await settled(lines);

    expect(response.headers['x-fphd-request-id']).toMatch(UUID_V7);
    expect(lines[0]?.req).toMatchObject({ id: response.headers['x-fphd-request-id'] });
  });

  it('keeps a forwarded id when told to, so a web line and an API line read as one flow', async () => {
    const { app, lines } = createApp({ servesWebApps: true });

    await request(app)
      .get('/topics')
      .set('X-Fphd-Request-Id', '019924a1-2c40-7000-8000-000000000001');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ id: '019924a1-2c40-7000-8000-000000000001' });
  });

  it('ignores a forwarded id by default, since a browser can send the header too', async () => {
    const { app, lines } = createApp();

    await request(app)
      .get('/topics')
      .set('X-Fphd-Request-Id', '019924a1-2c40-7000-8000-000000000001');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ id: expect.stringMatching(UUID_V7) });
    expect(JSON.stringify(lines[0])).not.toContain('019924a1-2c40-7000-8000-000000000001');
  });

  it('mints its own id for a request Front Door relayed, since a web app never goes through it', async () => {
    const { app, lines } = createApp({ servesWebApps: true });

    await request(app)
      .get('/topics')
      .set('X-Azure-Ref', '0abc123==')
      .set('X-Fphd-Request-Id', '019924a1-2c40-7000-8000-000000000001');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({
      id: expect.stringMatching(UUID_V7),
      azureRef: '0abc123==',
    });
    expect(JSON.stringify(lines[0])).not.toContain('019924a1-2c40-7000-8000-000000000001');
  });

  it('replaces a forwarded id that is not a uuid, rather than log what a stranger chose', async () => {
    const { app, lines } = createApp({ servesWebApps: true });

    await request(app).get('/topics').set('X-Fphd-Request-Id', 'chosen-by-the-caller');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ id: expect.stringMatching(UUID_V7) });
    expect(JSON.stringify(lines[0])).not.toContain('chosen-by-the-caller');
  });

  it("records Front Door's reference when it forwarded the request", async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics').set('X-Azure-Ref', '0abc123==');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ azureRef: '0abc123==' });
  });

  it('keeps every address out of the line, forwarded or not', async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics').set('X-Forwarded-For', '203.0.113.5, 198.51.100.7');
    await settled(lines);

    expect(JSON.stringify(lines[0])).not.toMatch(/203\.0\.113\.5|198\.51\.100\.7|127\.0\.0\.1|::1/);
  });

  it("omits Front Door's reference when no proxy set it", async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics');
    await settled(lines);

    expect(lines[0]?.req).not.toHaveProperty('azureRef');
  });

  it('marks a request from inside the environment as a web app call', async () => {
    const { app, lines } = createApp({ servesWebApps: true });

    await request(app).get('/topics');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ source: 'web' });
  });

  it('marks a request Front Door relayed as external', async () => {
    const { app, lines } = createApp({ servesWebApps: true });

    await request(app).get('/topics').set('X-Azure-Ref', '0abc123==');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ source: 'external' });
  });

  it('leaves the source off a web app line, where every request comes from outside', async () => {
    const { app, lines } = createApp();

    await request(app).get('/topics').set('X-Azure-Ref', '0abc123==');
    await settled(lines);

    expect(lines[0]?.req).not.toHaveProperty('source');
  });

  it('logs a server error response at error level, and a miss at info', async () => {
    const { app, lines } = createApp();

    await request(app).get('/broken');
    await request(app).get('/nowhere');
    await settled(lines);

    expect(lines[0]).not.toHaveProperty('err');

    expect(
      lines.map((line) => [line.level, (line.res as { statusCode: number }).statusCode]),
    ).toEqual([
      [50, 500],
      [30, 404],
    ]);
  });

  // Mounted ahead of the probes, unlike createBaseApp's, so the middleware sees them and the
  // ignore is what keeps the log empty.
  it.each(['/livez', '/readyz', '/readyz?full=1'])('skips the probe at %s', async (path) => {
    const { logger, lines } = createCapturingLogger('public-web');
    const app = express();
    app.use(requestLogging(logger));
    app.get(['/livez', '/readyz'], (_request, response) => response.json({}));

    await request(app).get(path);

    expect(await settled(lines)).toHaveLength(0);
  });

  it('uses the request path as express sees it, whatever router served it', async () => {
    const { logger, lines } = createCapturingLogger('public-web');
    const app = express();
    app.use(requestLogging(logger));
    app.use(
      '/api',
      express.Router().get('/topics', (_request, response) => response.json({})),
    );

    await request(app).get('/api/topics');
    await settled(lines);

    expect(lines[0]?.req).toMatchObject({ method: 'GET', url: '/api/topics' });
  });
});

describe('requestAwareLogger', () => {
  it("gives a handler's line the request line's id, under the same field and nothing more", async () => {
    const { logger, lines } = createCapturingLogger('public-web');
    const app = express();
    app.use(requestLogging(logger));
    app.get('/topics', (request, response) => {
      requestAwareLogger(logger, request).info({ count: 3 }, 'Topics loaded');
      response.json({});
    });

    await request(app).get('/topics?page=2').set('Cookie', 'session=secret');
    await settled(lines);

    const [handlerLine, requestLine] = lines as [{ req: { id: string } }, Record<string, unknown>];
    expect(handlerLine).toMatchObject({ count: 3, msg: 'Topics loaded' });
    expect(handlerLine.req).toEqual({ id: expect.stringMatching(UUID_V7) });
    expect(requestLine.req).toEqual({
      id: handlerLine.req.id,
      method: 'GET',
      url: '/topics?page=2',
    });
    expect(requestLine.res).toEqual({ statusCode: 200 });
    expect(JSON.stringify(handlerLine)).not.toContain('secret');
  });

  it('is the logger itself for a request the middleware never saw', async () => {
    const { logger, lines } = createCapturingLogger('public-web');
    let seen: unknown;
    const app = express();
    app.get('/topics', (request, response) => {
      seen = requestAwareLogger(logger, request);
      response.json({});
    });

    await request(app).get('/topics');

    expect(seen).toBe(logger);
    expect(await settled(lines)).toHaveLength(0);
  });
});

describe('addToRequestLine', () => {
  it('puts the fields on the request line, merged with any added before', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = express();
    app.use(requestLogging(logger));
    app.get('/topics', (_request, response) => {
      addToRequestLine(response, { refusal: { error: 'first' } });
      addToRequestLine(response, { refusal: { error: 'second' }, other: 1 });
      response.status(409).json({});
    });

    await request(app).get('/topics');
    await settled(lines);

    expect(lines).toEqual([
      expect.objectContaining({
        res: { statusCode: 409 },
        refusal: { error: 'second' },
        other: 1,
      }),
    ]);
  });

  it('puts the fields on a server error line too', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = express();
    app.use(requestLogging(logger));
    app.get('/broken', (_request, response) => {
      addToRequestLine(response, { stage: 'save' });
      response.status(500).json({});
    });

    await request(app).get('/broken');
    await settled(lines);

    expect(lines).toEqual([
      expect.objectContaining({ level: 50, res: { statusCode: 500 }, stage: 'save' }),
    ]);
  });

  it('keeps each request to its own fields when two are in flight at once', async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = express();
    app.use(requestLogging(logger));
    app.get('/topics/:name', async (request, response) => {
      addToRequestLine(response, { name: request.params.name });
      // The first request finishes after the second has started and added its own field.
      await new Promise((resolve) => setTimeout(resolve, request.params.name === 'a' ? 20 : 0));
      response.json({});
    });

    await Promise.all([request(app).get('/topics/a'), request(app).get('/topics/b')]);
    await settled(lines);

    expect(lines.map((line) => [(line.req as { url: string }).url, line.name]).sort()).toEqual([
      ['/topics/a', 'a'],
      ['/topics/b', 'b'],
    ]);
  });
});

describe('addToRequestLine from another copy of this package', () => {
  it('reaches the line, as a web app server build bundling its own copy needs', async () => {
    // The query makes a second instance of the module, as a bundler's copy is. TypeScript can't
    // resolve a specifier with a query, so it is passed as a value.
    const copy = './request-logging.ts?bundled-copy';
    const bundled: typeof import('./request-logging.ts') = await import(copy);
    expect(bundled.addToRequestLine).not.toBe(addToRequestLine);

    const { logger, lines } = createCapturingLogger('internal-web');
    const app = express();
    app.use(requestLogging(logger));
    app.get('/dashboard', (_request, response) => {
      bundled.addToRequestLine(response, { from: 'bundle' });
      response.json({});
    });

    await request(app).get('/dashboard');
    await settled(lines);

    expect(lines).toEqual([expect.objectContaining({ from: 'bundle' })]);
  });
});

describe('identifyRequest', () => {
  it("puts the user's id and roles on every later line and on the request line", async () => {
    const { logger, lines } = createCapturingLogger('internal-api');
    const app = express();
    app.use(requestLogging(logger));
    app.get('/topics', (request, response) => {
      request.log.info('Before');
      identifyRequest(request, response, { id: 'user-1', roles: ['Publisher'] });
      request.log.info('After');
      response.json({});
    });

    await request(app).get('/topics');
    await settled(lines);

    const user = { id: 'user-1', roles: ['Publisher'] };
    expect(lines).toEqual([
      expect.not.objectContaining({ user: expect.anything() }),
      expect.objectContaining({ msg: 'After', user }),
      expect.objectContaining({ res: { statusCode: 200 }, user }),
    ]);
    expect(lines[0]).toMatchObject({ msg: 'Before' });
  });

  it('replaces the user when a request is identified twice, rather than writing the key twice', async () => {
    // Raw text, since parsing the JSON would hide a repeated key.
    const raw: string[] = [];
    const logger = createLogger({
      name: 'internal-api',
      destination: new Writable({
        write(chunk, _encoding, callback) {
          raw.push(String(chunk));
          callback();
        },
      }),
    });
    const app = express();
    app.use(requestLogging(logger));
    app.get('/topics', (request, response) => {
      identifyRequest(request, response, { id: 'user-1', roles: ['Publisher'] });
      identifyRequest(request, response, { id: 'user-1', roles: ['Publisher', 'Reviewer'] });
      request.log.info('Handled');
      response.json({});
    });

    await request(app).get('/topics');
    await settled(raw);

    expect(raw).toHaveLength(2);
    for (const line of raw) {
      expect(line.match(/"user":/g)).toHaveLength(1);
      expect(JSON.parse(line).user).toEqual({ id: 'user-1', roles: ['Publisher', 'Reviewer'] });
    }
  });
});
