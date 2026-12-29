import { defineConfig } from 'vite';

import { createWebViteConfig } from '../../web-config.ts';

export default defineConfig(() => createWebViteConfig({ hmrPort: 24_679 }));
