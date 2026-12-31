export function sectionFailure(error: unknown, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError')
    throw error;
  return undefined;
}
