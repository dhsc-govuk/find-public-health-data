import { mergeConfig } from 'vitest/config';

import { integrationVitestConfig } from '../../vitest.integration-config.ts';
import { webVitestConfig } from '../../vitest.web-config.ts';

export default mergeConfig(webVitestConfig, integrationVitestConfig);
