import type { SqlClient } from '@fphd/db';
import { migrateToLatest } from '@fphd/db-operations';
import type { Logger } from '@fphd/logger';

import { openConsole } from './console.ts';
import {
  bootstrap,
  diagnose,
  importCoreData,
  importPublishedSnapshot,
  migrateLiveData,
  rebuildReadModels,
  reset,
  seedDummyData,
  status,
  terminateSessions,
} from './db-commands.ts';
import type { Config } from './load-config.ts';

/**
 * The capabilities a command may use, passed whole rather than as positional arguments, so
 * adding one does not change every command's signature.
 */
export interface CommandContext {
  sql: SqlClient;
  config: Config;
  logger: Logger;
}

export interface Command {
  description: string;
  /** The one optional argument a command takes, checked before the command runs. */
  argument?: { name: string; pattern: RegExp };
  run(context: CommandContext, argument?: string): Promise<void>;
}

/**
 * Keyed by the whole command line rather than nested by group, so the registry is also the
 * list of what can be run — `db` is the first group of several this image is expected to
 * grow, and a flat map keeps adding one to a single place.
 *
 * No word of a command name or argument may start with a dash. The db-ops workflow sets the
 * operations job's arguments with `az containerapp job update --args`, and the Azure CLI reads a
 * word starting with `--` as one of its own options and refuses to run.
 */
export const commands: Record<string, Command> = {
  'db bootstrap': {
    description: 'Create the owner group and the per-API login roles, resetting passwords',
    run: bootstrap,
  },
  'db migrate': {
    description: 'Apply every pending migration',
    run: ({ sql, logger }) =>
      migrateToLatest(sql, {
        onPreviewViewsLost: (error) =>
          logger.error(
            { err: error },
            'Could not recreate the preview views after the migration failed',
          ),
      }),
  },
  'db status': {
    description: 'Report the state of every migration, and fail if one blocks migrating',
    run: status,
  },
  'db import-core-data': {
    description: 'Load core content and upload reference data — idempotent, any environment',
    run: importCoreData,
  },
  'db seed-dummy-data': {
    description: 'Replace all dummy data with the committed seed, then rebuild the read models',
    run: seedDummyData,
  },
  'db import-published-snapshot': {
    description: 'Replace dev data with the approved-only published benchmark snapshot',
    run: importPublishedSnapshot,
  },
  'db migrate-live-data': {
    description: 'Apply an ordered approved-live baseline or incremental migration package',
    run: migrateLiveData,
  },
  'db rebuild-read-models': {
    description: 'Rebuild the read models from the published views',
    run: rebuildReadModels,
  },
  'db diagnose': {
    description:
      "Report running statements and table statistics, read-only; with an indicator's id or short id, explain its read-model refresh",
    argument: {
      name: 'indicator-id',
      pattern: /^(?:[0-9]{1,9}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i,
    },
    run: diagnose,
  },
  'db terminate-sessions': {
    description:
      "End this role's other sessions, such as one a job left running when it died; run it only while no other operations job is running",
    run: terminateSessions,
  },
  'db console': {
    description: 'Open psql on the database, for interactive use in the database console container',
    run: openConsole,
  },
  'db reset': {
    description:
      'Reset the database to its freshly created state so `db migrate` rebuilds from empty',
    run: (context) => reset(context),
  },
  'db reset-production': {
    description: 'Reset the database as `db reset` does, in production too',
    run: (context) => reset(context, { allowProduction: true }),
  },
};

export class UsageError extends Error {}

export function usage(): string {
  const entries = Object.entries(commands).map(
    ([name, { argument, description }]) =>
      [argument ? `${name} [${argument.name}]` : name, description] as const,
  );
  const width = Math.max(...entries.map(([name]) => name.length));
  const lines = entries.map(([name, description]) => `  ${name.padEnd(width)}  ${description}`);

  return ['Usage: operations <command>', '', 'Commands:', ...lines].join('\n');
}

export function resolveCommand(argv: readonly string[]): Command {
  const requested = argv.join(' ');
  const command = commands[requested];
  if (command !== undefined) return command;

  // A command that takes an argument is the words before it.
  const value = argv.at(-1);
  const name = argv.slice(0, -1).join(' ');
  const withArgument = commands[name];
  if (withArgument?.argument !== undefined && value !== undefined) {
    if (!withArgument.argument.pattern.test(value)) {
      throw new UsageError(`${name} takes an ${withArgument.argument.name}, not ${value}`);
    }
    return { ...withArgument, run: (context) => withArgument.run(context, value) };
  }

  throw new UsageError(requested === '' ? 'No command given' : `Unknown command: ${requested}`);
}
