import { createServer, type Server } from 'node:http';

import type { Express } from 'express';

import { installShutdownHandlers, type ShutdownOptions } from './shutdown.ts';

export interface StartServerOptions {
  app: Express;
  host: string;
  port: number;
  /** Taken whole, so no app can pass one number and forget the other. */
  shutdown: Pick<ShutdownOptions, 'drainDelayMs' | 'gracePeriodMs'>;
  onListening: () => void;
  /** The server could not bind, after which the process exits 1. */
  onListenError: (error: Error) => void;
  onStopping?: ShutdownOptions['onStopping'];
  onShutdown?: ShutdownOptions['onShutdown'];
  onForcedClose?: ShutdownOptions['onForcedClose'];
  onError?: ShutdownOptions['onError'];
}

/** Every app listens through here, so none can be left without signal handlers. */
export function startServer({
  app,
  host,
  port,
  shutdown,
  onListening,
  onListenError,
  onStopping,
  onShutdown,
  onForcedClose,
  onError,
}: StartServerOptions): Server {
  // `app.listen` would hand a bind error to the listening callback, so both events are ours.
  const server = createServer(app);

  installShutdownHandlers(server, {
    ...shutdown,
    onStopping,
    onDraining: () => {
      app.locals.draining = true;
    },
    onShutdown,
    onForcedClose,
    onError,
  });

  const failToListen = (error: Error) => {
    onListenError(error);
    process.exit(1);
  };
  server.once('error', failToListen);
  server.once('listening', () => {
    server.off('error', failToListen);
    onListening();
  });
  server.listen(port, host);

  return server;
}
