import { describe, expect, it } from 'vitest';

import {
  createMemorySessionStore,
  createRedisSessionStore,
  newSessionSecrets,
  openSession,
  type RedisCommands,
  readSessionCookieValue,
  sealSession,
  sessionCookieValue,
} from './session-store.ts';

describe('sealSession and openSession', () => {
  it('round-trips a session with its own id and key', () => {
    const secrets = newSessionSecrets();
    const data = { user: { sub: 'user-1' }, tokens: { access: 'a' } };

    expect(openSession(sealSession(data, secrets), secrets)).toEqual(data);
  });

  it('opens nothing with another key, or under another id', () => {
    const secrets = newSessionSecrets();
    const sealed = sealSession({ user: 'user-1' }, secrets);

    expect(openSession(sealed, { ...secrets, key: newSessionSecrets().key })).toBeUndefined();
    expect(openSession(sealed, { ...secrets, id: newSessionSecrets().id })).toBeUndefined();
  });

  it('seals the same session differently each time', () => {
    const secrets = newSessionSecrets();

    expect(sealSession({ a: 1 }, secrets).equals(sealSession({ a: 1 }, secrets))).toBe(false);
  });
});

describe('the session cookie', () => {
  it('carries the id and key, and reads back only a value of that shape', () => {
    const secrets = newSessionSecrets();

    expect(readSessionCookieValue(sessionCookieValue(secrets))).toEqual(secrets);
    expect(readSessionCookieValue('not-a-session')).toBeUndefined();
    expect(readSessionCookieValue(undefined)).toBeUndefined();
  });
});

describe('createMemorySessionStore', () => {
  it('forgets a session once its time is up', async () => {
    let now = 0;
    const store = createMemorySessionStore(() => now);
    await store.write('id-1', Buffer.from('sealed'), 60);

    expect(await store.read('id-1')).toEqual(Buffer.from('sealed'));
    now = 61_000;
    expect(await store.read('id-1')).toBeUndefined();
  });

  it("ends every session of a person's together", async () => {
    const store = createMemorySessionStore();
    for (const id of ['id-1', 'id-2']) {
      await store.write(id, Buffer.from(id), 60);
      await store.addToUser('oid-1', id);
    }
    await store.write('id-3', Buffer.from('id-3'), 60);

    await store.deleteForUser('oid-1');

    expect(await store.read('id-1')).toBeUndefined();
    expect(await store.read('id-2')).toBeUndefined();
    expect(await store.read('id-3')).toEqual(Buffer.from('id-3'));
  });
});

describe('createRedisSessionStore', () => {
  function fakeRedis() {
    const values = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const commands: RedisCommands & { ttls: Map<string, number> } = {
      ttls: new Map(),
      async get(key) {
        return values.get(key) ?? null;
      },
      async set(key, value, { EX }) {
        values.set(key, value);
        commands.ttls.set(key, EX);
      },
      async del(keys) {
        for (const key of Array.isArray(keys) ? keys : [keys]) {
          values.delete(key);
          sets.delete(key);
        }
      },
      async sAdd(key, member) {
        sets.set(key, (sets.get(key) ?? new Set()).add(member));
      },
      async sMembers(key) {
        return [...(sets.get(key) ?? [])];
      },
      async expire(key, seconds) {
        commands.ttls.set(key, seconds);
      },
    };
    return commands;
  }

  it('keeps a session under session:<id>, expiring as told', async () => {
    const redis = fakeRedis();
    const store = createRedisSessionStore(redis);

    await store.write('id-1', Buffer.from('sealed'), 900);

    expect(await store.read('id-1')).toEqual(Buffer.from('sealed'));
    expect(redis.ttls.get('session:id-1')).toBe(900);
  });

  it("ends a person's sessions through their index", async () => {
    const redis = fakeRedis();
    const store = createRedisSessionStore(redis);
    await store.write('id-1', Buffer.from('a'), 900);
    await store.addToUser('oid-1', 'id-1');

    await store.deleteForUser('oid-1');

    expect(await store.read('id-1')).toBeUndefined();
    expect(await redis.sMembers('user-sessions:oid-1')).toEqual([]);
  });
});
