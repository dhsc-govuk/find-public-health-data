import type { ViteUserConfig as VitestUserConfig } from 'vitest/config';

import { notGovukAlias, notGovukInlineDeps } from './not-govuk-config.ts';

/**
 * Shared by every project that renders React components in its tests: the web apps and the
 * packages that own the components. Vitest does not pass the root config's `test` options
 * down to projects, so each of them re-exports this as its own config.
 *
 * The environment stays Node so loader and data tests run without a DOM; a component test
 * opts in with `// @vitest-environment jsdom` at the top of the file.
 */
export const webVitestConfig = {
  resolve: {
    alias: notGovukAlias,
  },
  test: {
    server: {
      deps: {
        inline: notGovukInlineDeps,
      },
    },
  },
} satisfies VitestUserConfig;
