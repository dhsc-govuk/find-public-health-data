import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Logger } from '@fphd/logger';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { createBaseApp } from './base-app.ts';
import { startServer } from './server.ts';
import { serverLogging } from './server-logging.ts';

describe('startServer', () => {
  const signals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT'];
  const opened: Server[] = [];
  let signalListeners: Map<NodeJS.Signals, unknown[]>;
  let exit: MockInstance<typeof process.exit>;

  function stubLogger() {
    return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() } as unknown as Logger;
  }

  function start(logger: Logger, port: number): Server {
    const server = startServer({
      app: createBaseApp({ serviceName: 'public-api' }),
      host: '127.0.0.1',
      port,
      shutdown: { gracePeriodMs: 1_000, drainDelayMs: 0 },
      ...serverLogging(logger, { port, revision: 'abc123' }),
    });
    opened.push(server);
    return server;
  }

  beforeEach(() => {
    signalListeners = new Map(signals.map((signal) => [signal, process.listeners(signal)]));
    exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  });

  afterEach(async () => {
    exit.mockRestore();
    // startServer installs signal handlers on the test process; take them off again.
    for (const signal of signals) {
      for (const listener of process.listeners(signal)) {
        if (!signalListeners.get(signal)?.includes(listener)) process.off(signal, listener);
      }
    }
    await Promise.all(
      opened
        .splice(0)
        .filter((server) => server.listening)
        .map((server) => new Promise((resolve) => server.close(resolve))),
    );
  });

  it('logs Listening once bound, and leaves the process running', async () => {
    const logger = stubLogger();

    const server = start(logger, 0);
    await vi.waitFor(() =>
      expect(logger.info).toHaveBeenCalledWith({ port: 0, revision: 'abc123' }, 'Listening'),
    );

    expect(server.listening).toBe(true);
    expect(exit).not.toHaveBeenCalled();
  });

  it('logs Stopping as a signal arrives and Stopped once the stop is done', async () => {
    const logger = stubLogger();
    const server = start(logger, 0);
    await vi.waitFor(() => expect(server.listening).toBe(true));

    // Called directly: emitting SIGTERM on the test process would reach the runner's own handlers.
    const [onSigterm] = process
      .listeners('SIGTERM')
      .filter((listener) => !signalListeners.get('SIGTERM')?.includes(listener));
    expect(onSigterm).toBeDefined();
    onSigterm?.('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));

    const messages = vi.mocked(logger.info).mock.calls.map(([, message]) => message);
    expect(messages).toEqual(['Listening', 'Stopping', 'Stopped']);
    expect(logger.info).toHaveBeenCalledWith(
      { signal: 'SIGTERM', gracePeriodMs: 1_000, drainMs: 0, closeMs: 800, reserveMs: 200 },
      'Stopping',
    );
  });

  it('logs fatal and exits 1 when the port is taken, never claiming to listen', async () => {
    const occupant = createServer();
    opened.push(occupant);
    await new Promise<void>((resolve) => occupant.listen(0, '127.0.0.1', resolve));
    const { port } = occupant.address() as AddressInfo;
    const logger = stubLogger();

    start(logger, port);
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));

    expect(logger.fatal).toHaveBeenCalledWith(
      { err: expect.objectContaining({ code: 'EADDRINUSE' }), port },
      'Could not listen',
    );
    expect(logger.info).not.toHaveBeenCalledWith(expect.anything(), 'Listening');
  });
});
