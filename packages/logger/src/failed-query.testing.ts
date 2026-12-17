import { DrizzleQueryError } from 'drizzle-orm';

/** Bound as a failed query's parameter, so a test can check no log line carries it. */
export const MARKER = 'marker-3f9c2e';

export function postgresError(): Error {
  return Object.assign(new Error('division by zero'), {
    code: '22012',
    severity: 'ERROR',
    routine: 'int4div',
  });
}

export function failedQuery(): DrizzleQueryError {
  return new DrizzleQueryError(
    'select $1::text, 1/0',
    [MARKER, `line one\n${MARKER}`],
    postgresError(),
  );
}
