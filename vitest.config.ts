import { configDefaults, defineConfig } from 'vitest/config';

const databaseTests = [
  'packages/connections/src/connection-access.test.ts',
  'packages/billing/tests/**/*.test.ts',
  'packages/database/**/*.test.ts',
  'apps/api/src/billing/**/*.test.ts',
  'packages/workflows/src/{audiences,automations,signals}/**/*.test.ts',
  'apps/api/src/{audiences,automations,connections,integrations,signals}/**/*.test.ts',
  'apps/api/src/connect-to-temporal.test.ts',
  'apps/api/src/settings/**/*.test.ts',
  'apps/api/src/{columns,data-source,runs}/**/*.test.ts',
  'apps/api/src/leads/{lead-routes,typed-dates}.test.ts',
  'apps/api/src/imports/import-{agreements,files,routes,withdrawals}.test.ts',
  'apps/api/src/lists/{list,tool}-routes.test.ts',
  'apps/api/src/people/**/*.test.ts',
  'apps/api/src/sites/*-routes.test.ts',
  'apps/api/src/workspaces/**/*.test.ts',
  'apps/api/src/tenant-separation.test.ts',
  'packages/workflows/src/runs/**/*.test.ts',
  'apps/worker/src/{create-check-site,hide-activity-values,main}.test.ts',
  'packages/workflows/src/{lead-index,list-build,people-search}.test.ts',
  'packages/workflows/src/areas/{lists,sites}-activities.test.ts',
  'packages/workflows/src/companies/{add-companies,company-search}.test.ts',
  'apps/api/src/companies/**/*.test.ts',
  'packages/workflows/src/tools/**/*.test.ts',
  'packages/workflows/src/billing/**/*.test.ts',
];

const speedTests = '**/*.speed.test.ts';

const shared = {
  exclude: [...configDefaults.exclude, 'apps/web/e2e/**', speedTests],
  hookTimeout: 60_000,
  testTimeout: 60_000,
};

export default defineConfig({
  test: {
    allowOnly: false,
    maxWorkers: '50%',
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
          name: 'speed',
          include: [speedTests],
          exclude: configDefaults.exclude,
          fileParallelism: false,
          globalSetup: ['packages/database/tests/start-postgres.ts'],
          sequence: { groupOrder: 1 },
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
