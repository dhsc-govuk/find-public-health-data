import type { PendingQuery } from 'postgres';

/**
 * Runs a statement that an abandoned upload cancels on the server, so a long insert or delete
 * stops and the transaction rolls back rather than running to its end first.
 */
export async function cancellable<T extends readonly (object | undefined)[]>(
  signal: AbortSignal,
  query: PendingQuery<T>,
): Promise<T> {
  signal.throwIfAborted();
  const cancel = () => {
    query.cancel();
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await query;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
