/** The SQLSTATE Postgres reports when a write breaks a unique constraint or index. */
export const UNIQUE_VIOLATION = '23505';
/**
 * The SQLSTATE Postgres reports when a write breaks an exclusion constraint, such as the one that
 * stops two indicators holding the same slug.
 */
export const EXCLUSION_VIOLATION = '23P01';

/**
 * Whether `error`, or any error in its chain of causes, has `field` set to `value`. Drizzle wraps
 * the Postgres driver's error, so fields such as `code` are on a `cause` rather than on the error
 * that is thrown.
 */
function hasCause(error: unknown, field: 'code' | 'constraint_name', value: string): boolean {
  for (let current = error; current !== null && current !== undefined; ) {
    if (typeof current !== 'object') return false;
    if (field in current && (current as Record<string, unknown>)[field] === value) return true;
    current = (current as { cause?: unknown }).cause;
  }

  return false;
}

export function hasSqlState(error: unknown, sqlState: string): boolean {
  return hasCause(error, 'code', sqlState);
}

export function violatesConstraint(error: unknown, constraint: string): boolean {
  return hasCause(error, 'constraint_name', constraint);
}
