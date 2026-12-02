import { ManagedIdentityCredential } from '@azure/identity';
import { EntraIdCredentialsProviderFactory, REDIS_SCOPE_DEFAULT } from '@redis/entraid';
import { createClient } from 'redis';

import { createRedisSessionStore, type SessionStore } from './session-store.ts';

export interface RedisConnectionOptions {
  host: string;
  port: number;
  /** `entra` signs in with the app's managed identity over TLS, `none` is a local Redis. */
  auth: 'entra' | 'none';
  /** The managed identity's client ID, for `entra`. */
  clientId?: string | undefined;
  /**
   * Hears connection errors, such as a dropped connection or a maintenance event, after which the
   * client reconnects by itself. node-redis throws an error that has no listener, which would end
   * the process.
   */
  onError: (error: unknown) => void;
}

/**
 * Connects to Redis and keeps sessions there. Deployed, the app signs in with its managed
 * identity, as it does to Postgres, because Azure Managed Redis has access keys turned off.
 */
export async function connectRedisSessionStore({
  host,
  port,
  auth,
  clientId,
  onError,
}: RedisConnectionOptions): Promise<{ store: SessionStore; close: () => Promise<void> }> {
  const client =
    auth === 'entra'
      ? createClient({
          socket: { host, port, tls: true },
          credentialsProvider: EntraIdCredentialsProviderFactory.createForDefaultAzureCredential({
            credential: new ManagedIdentityCredential(clientId === undefined ? {} : { clientId }),
            scopes: REDIS_SCOPE_DEFAULT,
            tokenManagerConfig: { expirationRefreshRatio: 0.8 },
          }),
        })
      : createClient({ socket: { host, port } });

  client.on('error', onError);
  await client.connect();

  return {
    store: createRedisSessionStore(client),
    close: async () => {
      await client.close();
    },
  };
}
