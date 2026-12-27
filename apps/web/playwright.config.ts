import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const environmentFile = join(import.meta.dirname, '.env.local');
if (existsSync(environmentFile)) {
  process.loadEnvFile(environmentFile);
}

const apiURL = 'http://127.0.0.1:4318';
const baseURL = 'http://127.0.0.1:4317';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'clerk', testMatch: 'clerk.setup.ts' },
    {
      name: 'light',
      dependencies: ['clerk'],
      use: { ...devices['Desktop Chrome'], colorScheme: 'light' },
    },
    {
      name: 'dark',
      dependencies: ['clerk'],
      use: { ...devices['Desktop Chrome'], colorScheme: 'dark' },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @swift-wing/api run start:disposable',
      env: {
        CLERK_PUBLISHABLE_KEY: process.env['VITE_CLERK_PUBLISHABLE_KEY'] ?? '',
        HOST: '127.0.0.1',
        PORT: '4318',
      },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      url: `${apiURL}/health`,
      reuseExistingServer: false,
    },
    {
      command: 'pnpm run start',
      env: { API_URL: apiURL, APP_URL: baseURL, HOST: '127.0.0.1', PORT: '4317' },
      url: baseURL,
      reuseExistingServer: false,
    },
  ],
});
