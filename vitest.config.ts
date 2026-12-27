import { configDefaults, defineConfig } from 'vitest/config';

const databaseTests = [
  'packages/connections/src/connection-access.test.ts',
  'packages/database/**/*.test.ts',
  'packages/workflows/src/audiences/**/*.test.ts',
  'apps/api/src/{audiences,connections}/**/*.test.ts',
  'apps/api/src/connect-to-temporal.test.ts',
  'apps/api/src/data-source/**/*.test.ts',
  'apps/api/src/sheets/**/*.test.ts',
  'apps/api/src/workspaces/**/*.test.ts',
  'apps/worker/src/{hide-activity-values,main}.test.ts',
];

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
          exclude: [...shared.exclude, ...databaseTests],
        },
      },
      {
        test: {
          ...shared,
          name: 'database',
          include: databaseTests,
          globalSetup: ['packages/database/tests/start-postgres.ts'],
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
