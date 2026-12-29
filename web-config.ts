import type { Config } from '@react-router/dev/config';
import { reactRouter } from '@react-router/dev/vite';
import type { UserConfig } from 'vite';

import { notGovukAlias, notGovukInlineDeps } from './not-govuk-config.ts';

interface WebViteConfigOptions {
  hmrPort: number;
}

export function createWebViteConfig({ hmrPort }: WebViteConfigOptions): UserConfig {
  return {
    css: {
      preprocessorOptions: {
        scss: {
          quietDeps: true,
          silenceDeprecations: ['if-function', 'import'],
        },
      },
    },
    resolve: {
      alias: notGovukAlias,
    },
    ssr: {
      noExternal: notGovukInlineDeps,
    },
    server: {
      hmr: {
        port: hmrPort,
      },
    },
    build: {
      cssMinify: 'esbuild',
    },
    environments: {
      ssr: {
        build: {
          rollupOptions: {
            input: './server/app.ts',
          },
        },
      },
    },
    plugins: reactRouter(),
  };
}

export const reactRouterConfig = {
  appDirectory: 'src',
  buildDirectory: 'dist',
  ssr: true,
  future: {
    // Hands Vite the client entry and route modules, so a cold dev server pre-bundles their dependencies.
    unstable_optimizeDeps: true,
  },
} satisfies Config;
