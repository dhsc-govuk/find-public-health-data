import { defineConfig } from 'vitest/config';

import { SlowestFirstSequencer } from './vitest.sequencer.ts';

export default defineConfig({
  test: {
    // Runs once per vitest invocation; a no-op unless INTEGRATION_DB=1 (set by
    // test:integration), where it builds the template databases.
    globalSetup: ['./vitest.global-setup.ts'],
    projects: ['apps/*', 'packages/*', 'tools/*'],
    sequence: { sequencer: SlowestFirstSequencer },
  },
});
