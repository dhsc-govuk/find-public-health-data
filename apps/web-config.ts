import type { Config } from '@react-router/dev/config';
import { reactRouter } from '@react-router/dev/vite';
import type { UserConfig } from 'vite';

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
      alias: {
        '@not-govuk/sass-base': '@not-govuk/sass-base/vite',
      },
    },
    ssr: {
      noExternal: [/@not-govuk/, /@react-foundry/],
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
