/** Elapsed time in whole seconds, such as "8s", "41m 12s" or "1h 02m 05s". */
export function formatElapsed(milliseconds: number): string {
  const seconds = Math.round(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  if (hours > 0) return `${hours}h ${twoDigits(minutes)}m ${twoDigits(rest)}s`;
  if (minutes > 0) return `${minutes}m ${twoDigits(rest)}s`;
  return `${rest}s`;
}

/**
 * Runs one stage of the Pholio export and logs how long it took, so the export job's log shows
 * where the time goes. A stage that fails logs nothing, and its error is reported as it is.
 */
export async function timedStage<T>(
  name: string,
  run: () => Promise<T>,
  now: () => number = () => performance.now(),
): Promise<T> {
  const started = now();
  const result = await run();
  console.log(`stage ${name}: ${formatElapsed(now() - started)}`);
  return result;
}
