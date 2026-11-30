import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Where sessions are kept: Redis when deployed, so that any replica can serve any request, and
 * memory in tests. A store only ever holds sessions sealed with keys it doesn't have.
 */
export interface SessionStore {
  read(id: string): Promise<Buffer | undefined>;
  /** Keeps the sealed session for `ttlSeconds`, replacing any it held under the id. */
  write(id: string, sealed: Buffer, ttlSeconds: number): Promise<void>;
  delete(id: string): Promise<void>;
  /** Notes that the session belongs to the person, so that their sessions can be ended together. */
  addToUser(oid: string, id: string): Promise<void>;
  /** Ends every session of the person's that the store holds. */
  deleteForUser(oid: string): Promise<void>;
}

/** A store in memory, for tests and for a local app with a single process. */
export function createMemorySessionStore(clock: () => number = Date.now): SessionStore {
  const sessions = new Map<string, { sealed: Buffer; expiresAt: number }>();
  const byUser = new Map<string, Set<string>>();

  return {
    async read(id) {
      const entry = sessions.get(id);
      if (entry === undefined) return undefined;
      if (entry.expiresAt <= clock()) {
        sessions.delete(id);
        return undefined;
      }
      return entry.sealed;
    },
    async write(id, sealed, ttlSeconds) {
      sessions.set(id, { sealed, expiresAt: clock() + ttlSeconds * 1000 });
    },
    async delete(id) {
      sessions.delete(id);
    },
    async addToUser(oid, id) {
      byUser.set(oid, (byUser.get(oid) ?? new Set()).add(id));
    },
    async deleteForUser(oid) {
      for (const id of byUser.get(oid) ?? []) sessions.delete(id);
      byUser.delete(oid);
    },
  };
}

/** The parts of a Redis client the store uses, so that a test can stand in for one. */
export interface RedisCommands {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  del(keys: string | string[]): Promise<unknown>;
  sAdd(key: string, member: string): Promise<unknown>;
  sMembers(key: string): Promise<string[]>;
  expire(key: string, seconds: number): Promise<unknown>;
}

/** How long a person's index of sessions outlives its newest session, at most. */
const USER_INDEX_TTL_SECONDS = 30 * 24 * 60 * 60;

/** A store in Redis: `session:<id>` holds a session, and `user-sessions:<oid>` a person's ids. */
export function createRedisSessionStore(redis: RedisCommands): SessionStore {
  return {
    async read(id) {
      const value = await redis.get(`session:${id}`);
      return value === null ? undefined : Buffer.from(value, 'base64');
    },
    async write(id, sealed, ttlSeconds) {
      await redis.set(`session:${id}`, sealed.toString('base64'), { EX: ttlSeconds });
    },
    async delete(id) {
      await redis.del(`session:${id}`);
    },
    async addToUser(oid, id) {
      await redis.sAdd(`user-sessions:${oid}`, id);
      await redis.expire(`user-sessions:${oid}`, USER_INDEX_TTL_SECONDS);
    },
    async deleteForUser(oid) {
      const ids = await redis.sMembers(`user-sessions:${oid}`);
      await redis.del([...ids.map((id) => `session:${id}`), `user-sessions:${oid}`]);
    },
  };
}

/** A new session's id and key, each 32 random bytes, as the cookie carries them. */
export function newSessionSecrets(): { id: string; key: string } {
  return { id: randomBytes(32).toString('base64url'), key: randomBytes(32).toString('base64url') };
}

/** The cookie's value, `<id>.<key>`. */
export function sessionCookieValue({ id, key }: { id: string; key: string }): string {
  return `${id}.${key}`;
}

/** The id and key a cookie's value carries, or undefined for a value that isn't one. */
export function readSessionCookieValue(
  value: string | undefined,
): { id: string; key: string } | undefined {
  const match =
    value === undefined ? null : /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/.exec(value);
  return match === null ? undefined : { id: match[1] as string, key: match[2] as string };
}

/**
 * Encrypts a session with its own key (AES-256-GCM), with a fresh nonce for each write and the
 * session's id as additional data, so that a sealed session can't be moved to another id.
 */
export function sealSession(data: unknown, { id, key }: { id: string; key: string }): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), nonce);
  cipher.setAAD(Buffer.from(id));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
}

/** Decrypts a sealed session, or undefined when the key or id don't match it. */
export function openSession(sealed: Buffer, { id, key }: { id: string; key: string }): unknown {
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(key, 'base64url'),
      sealed.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(sealed.subarray(12, 28));
    const plaintext = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
    return JSON.parse(plaintext.toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
}
