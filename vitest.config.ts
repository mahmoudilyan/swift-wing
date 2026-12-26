import { configDefaults, defineConfig } from 'vitest/config';

const shared = {
  exclude: [...configDefaults.exclude, 'apps/web/e2e/**'],
  hookTimeout: 60_000,
  testTimeout: 60_000,
};

export default defineConfig({
  test: {
    allowOnly: false,
    projects: [
      {
        test: {
          ...shared,
          name: 'node',
          include: ['**/*.{test,spec}.{mts,ts}'],
        },
      },
      {
        test: {
          ...shared,
          name: 'dom',
          environment: 'jsdom',
          include: ['**/*.{test,spec}.tsx'],
        },
      },
    ],
  },
});
