import { describe, expect, it, vi } from 'vitest';

import {
  type Command,
  type CommandContext,
  commands,
  resolveCommand,
  UsageError,
  usage,
} from './commands.ts';

describe('resolveCommand', () => {
  it('resolves a command from its words', () => {
    expect(resolveCommand(['db', 'migrate'])).toBe(commands['db migrate']);
  });

  it('resolves the production reset only by its own name', () => {
    expect(resolveCommand(['db', 'reset-production'])).toBe(commands['db reset-production']);
    expect(resolveCommand(['db', 'reset'])).toBe(commands['db reset']);
  });

  it('rejects an unknown command by name', () => {
    expect(() => resolveCommand(['db', 'drop'])).toThrow(UsageError);
    expect(() => resolveCommand(['db', 'drop'])).toThrow(/db drop/);
  });

  it('rejects a group with no command after it', () => {
    expect(() => resolveCommand(['db'])).toThrow(UsageError);
  });

  it('rejects no arguments at all, rather than defaulting to something', () => {
    expect(() => resolveCommand([])).toThrow(UsageError);
  });

  it('passes the argument of a command that takes one', async () => {
    const run = vi.spyOn(commands['db diagnose'] as Command, 'run').mockResolvedValue();
    const id = '0b6f5c1e-3a52-4c8e-9d1f-6f2a7b8c9d0e';
    const context = {} as CommandContext;

    await resolveCommand(['db', 'diagnose', id]).run(context);

    expect(run).toHaveBeenCalledWith(context, id);
    run.mockRestore();
  });

  it('accepts a short id as well as a UUID', async () => {
    const run = vi.spyOn(commands['db diagnose'] as Command, 'run').mockResolvedValue();
    const context = {} as CommandContext;

    await resolveCommand(['db', 'diagnose', '108']).run(context);

    expect(run).toHaveBeenCalledWith(context, '108');
    run.mockRestore();
  });

  it('runs a command that takes an argument without one', () => {
    expect(resolveCommand(['db', 'diagnose'])).toBe(commands['db diagnose']);
  });

  it('rejects an argument that is not the kind the command takes', () => {
    expect(() => resolveCommand(['db', 'diagnose', 'nope'])).toThrow(/indicator-id, not nope/);
  });

  it('rejects an argument to a command that takes none', () => {
    expect(() => resolveCommand(['db', 'migrate', '0b6f5c1e-3a52-4c8e-9d1f-6f2a7b8c9d0e'])).toThrow(
      UsageError,
    );
  });
});

describe('commands', () => {
  it('registers the data lifecycle commands, and not the retired seed name', () => {
    expect(Object.keys(commands)).toEqual([
      'db bootstrap',
      'db migrate',
      'db status',
      'db import-core-data',
      'db seed-dummy-data',
      'db import-published-snapshot',
      'db migrate-live-data',
      'db rebuild-read-models',
      'db diagnose',
      'db terminate-sessions',
      'db console',
      'db reset',
      'db reset-production',
    ]);
  });

  it('names every command without a word starting with a dash, which the Azure CLI would refuse', () => {
    const dashed = Object.keys(commands).filter((name) =>
      name.split(' ').some((word) => word.startsWith('-')),
    );

    expect(dashed).toEqual([]);
  });
});

describe('usage', () => {
  it('lists every registered command, so the registry cannot outgrow the help', () => {
    const text = usage();

    for (const name of Object.keys(commands)) {
      expect(text).toContain(name);
    }
  });
});
