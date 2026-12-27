import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const environmentFile = join(import.meta.dirname, '.env.local');
if (existsSync(environmentFile)) {
  process.loadEnvFile(environmentFile);
}

const { E2E_API_PORT = '4318', E2E_WEB_PORT = '4317' } = process.env;
const apiURL = `http://127.0.0.1:${E2E_API_PORT}`;
const baseURL = `http://127.0.0.1:${E2E_WEB_PORT}`;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'clerk', testMatch: 'clerk.setup.ts' },
    { name: 'desktop', dependencies: ['clerk'], use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', dependencies: ['clerk'], use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'pnpm --filter @swift-wing/api run start:disposable',
      env: {
        CLERK_PUBLISHABLE_KEY: process.env['VITE_CLERK_PUBLISHABLE_KEY'] ?? '',
        DEFAULT_MONTHLY_ALLOWANCE_MICROS: '10000000',
        HOST: '127.0.0.1',
        PORT: E2E_API_PORT,
      },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      url: `${apiURL}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: 'pnpm run start',
      env: { API_URL: apiURL, APP_URL: baseURL, HOST: '127.0.0.1', PORT: E2E_WEB_PORT },
      url: baseURL,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
