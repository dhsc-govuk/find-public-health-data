import { mergeConfig } from 'vitest/config';

import { integrationVitestConfig } from '../../vitest.integration-config.ts';
import { webVitestConfig } from '../../vitest.web-config.ts';

// The indicator page's integration tests build a database from a template, so they need the
// database timeouts as well as the web settings.
export default mergeConfig(webVitestConfig, integrationVitestConfig);
