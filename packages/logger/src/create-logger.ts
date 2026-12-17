import { type DestinationStream, type LogFn, type Logger, type LoggerOptions, pino } from 'pino';

import { serializeError, withMessageScrubbed } from './serialize-error.ts';

export interface CreateLoggerOptions {
  /** Service name attached to every log line (e.g. 'public-api'). */
  name: string;
  /** Defaults to 'info'. Node apps pass this from their config. */
  level?: LoggerOptions['level'];
  pretty?: boolean;
  /** Pretty output only: print each request's `req` and `res` in full rather than one summary
   * line. JSON output always carries them. */
  requestDetails?: boolean;
  /** Where lines go; stdout by default. Pretty output is off when one is given. */
  destination?: DestinationStream;
}

/** `method url status time`, appended to the message of request lines only. */
const requestSummary =
  '{msg}{if req.method} {req.method} {req.url}{end}{if res.statusCode} {res.statusCode} {responseTime}ms{end}';

const prettyOptions = { colorize: true, translateTime: 'SYS:HH:MM:ss.l' };

/**
 * Local development only — the guards keep a stray pretty flag from resolving pino-pretty
 * where it is absent (a devDependency, not in production installs; never in the browser).
 */
function prettyTransport(
  pretty: boolean | undefined,
  requestDetails: boolean | undefined,
): LoggerOptions['transport'] {
  // `process` is undefined in the browser bundles used by the web apps.
  const isNodeRuntime = typeof process !== 'undefined' && process.versions?.node !== undefined;
  // biome-ignore lint/style/noProcessEnv: pino-pretty is absent from production installs
  if (!pretty || !isNodeRuntime || process.env.NODE_ENV === 'production') {
    return undefined;
  }

  return {
    target: 'pino-pretty',
    options: requestDetails
      ? { ...prettyOptions, ignore: 'pid,hostname' }
      : {
          ...prettyOptions,
          // The signed-in user is left out too. Locally it is whoever is at the keyboard, and it
          // would add several lines to every line after sign-in.
          ignore: 'pid,hostname,req,res,responseTime,user',
          messageFormat: requestSummary,
        },
  };
}

/**
 * The single shared entry point for logging across all four apps — Node services and browser
 * bundles alike (pino resolves to its browser build under a bundler). This package never
 * reads app configuration itself: level and pretty flow in from each app.
 */
export function createLogger(options: CreateLoggerOptions): Logger {
  const loggerOptions: LoggerOptions = {
    name: options.name,
    level: options.level ?? 'info',
    serializers: { err: serializeError },
    hooks: {
      logMethod(args, method) {
        method.apply(this, withMessageScrubbed(args) as Parameters<LogFn>);
      },
    },
  };

  if (options.destination !== undefined) {
    return pino(loggerOptions, options.destination);
  }

  const transport = prettyTransport(options.pretty, options.requestDetails);
  if (transport !== undefined) {
    loggerOptions.transport = transport;
  }

  return pino(loggerOptions);
}
