import { describe, expect, it } from 'vitest';

import { failedQuery, MARKER } from './failed-query.testing.ts';
import { createCapturingLogger } from './testing.ts';

describe('createLogger', () => {
  it("logs a failed query's statement and Postgres code, not its parameters", () => {
    const { logger, lines } = createCapturingLogger('test');

    logger.error({ err: failedQuery() }, 'Command failed');

    expect(lines).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain(MARKER);
    expect(lines[0]).toMatchObject({
      err: {
        type: 'DrizzleQueryError',
        message: 'Failed query: division by zero',
        query: 'select $1::text, 1/0',
        cause: {
          message: 'division by zero',
          code: '22012',
          severity: 'ERROR',
          routine: 'int4div',
        },
      },
    });
  });

  it('takes the message from a failed query without its parameters when a call gives none', () => {
    const { logger, lines } = createCapturingLogger('test');

    logger.error({ err: failedQuery() });
    logger.error(failedQuery());

    expect(JSON.stringify(lines)).not.toContain(MARKER);
    expect(lines).toMatchObject([{ msg: 'Failed query' }, { msg: 'Failed query' }]);
  });

  it('keeps the message a call gives', () => {
    const { logger, lines } = createCapturingLogger('test');

    logger.error({ err: failedQuery() }, 'Command failed');

    expect(lines).toMatchObject([{ msg: 'Command failed' }]);
  });
});
