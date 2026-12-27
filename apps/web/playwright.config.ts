import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const environmentFile = join(import.meta.dirname, '.env.local');
if (existsSync(environmentFile)) {
  process.loadEnvFile(environmentFile);
}

const {
  E2E_ADS_API_PORT = '4358',
  E2E_ADS_WEB_PORT = '4357',
  E2E_API_PORT = '4318',
  E2E_BILLING_API_PORT = '4328',
  E2E_BILLING_WEB_PORT = '4327',
  E2E_LEADS_API_PORT = '4348',
  E2E_LEADS_WEB_PORT = '4347',
  E2E_LISTS_API_PORT = '4338',
  E2E_LISTS_WEB_PORT = '4337',
  E2E_WEB_PORT = '4317',
} = process.env;
const apiURL = `http://127.0.0.1:${E2E_API_PORT}`;
const baseURL = `http://127.0.0.1:${E2E_WEB_PORT}`;
const adsApiURL = `http://127.0.0.1:${E2E_ADS_API_PORT}`;
const adsURL = `http://127.0.0.1:${E2E_ADS_WEB_PORT}`;
const adsTests = '**/e2e/ads/*.spec.ts';
const billingApiURL = `http://127.0.0.1:${E2E_BILLING_API_PORT}`;
const billingURL = `http://127.0.0.1:${E2E_BILLING_WEB_PORT}`;
const billingTests = '**/e2e/billing/*.spec.ts';
const leadsApiURL = `http://127.0.0.1:${E2E_LEADS_API_PORT}`;
const leadsURL = `http://127.0.0.1:${E2E_LEADS_WEB_PORT}`;
const leadsTests = '**/e2e/leads/*.spec.ts';
const listsApiURL = `http://127.0.0.1:${E2E_LISTS_API_PORT}`;
const listsURL = `http://127.0.0.1:${E2E_LISTS_WEB_PORT}`;
const listsTests = '**/e2e/lists/*.spec.ts';
const workflowsTests = '**/e2e/workflows/*.spec.ts';
const startTimeout = 180_000;
const stop = { signal: 'SIGTERM', timeout: 10_000 } as const;
const clerkKey = process.env['VITE_CLERK_PUBLISHABLE_KEY'] ?? '';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'clerk', testMatch: 'clerk.setup.ts' },
    {
      name: 'desktop',
      dependencies: ['clerk'],
      testIgnore: [adsTests, billingTests, leadsTests, listsTests, workflowsTests],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'phone',
      dependencies: ['clerk'],
      testIgnore: [adsTests, billingTests, leadsTests, listsTests, workflowsTests],
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'billing',
      dependencies: ['clerk'],
      fullyParallel: false,
      testMatch: billingTests,
      use: { ...devices['Desktop Chrome'], baseURL: billingURL },
      workers: 1,
    },
    {
      name: 'ads',
      dependencies: ['clerk'],
      fullyParallel: false,
      testMatch: adsTests,
      use: { ...devices['Desktop Chrome'], baseURL: adsURL, timezoneId: 'Europe/Berlin' },
      workers: 1,
    },
    {
      name: 'leads',
      dependencies: ['clerk'],
      fullyParallel: false,
      testMatch: [leadsTests, workflowsTests],
      use: { ...devices['Desktop Chrome'], baseURL: leadsURL },
      workers: 1,
    },
    {
      name: 'lists',
      dependencies: ['clerk'],
      fullyParallel: false,
      testMatch: listsTests,
      use: { ...devices['Desktop Chrome'], baseURL: listsURL },
      workers: 1,
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @swift-wing/api run start:disposable',
      env: {
        CLERK_PUBLISHABLE_KEY: clerkKey,
        DEFAULT_MONTHLY_ALLOWANCE_MICROS: '10000000',
        HOST: '127.0.0.1',
        PORT: E2E_API_PORT,
      },
      gracefulShutdown: stop,
      url: `${apiURL}/health`,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm run start',
      env: { API_URL: apiURL, APP_URL: baseURL, HOST: '127.0.0.1', PORT: E2E_WEB_PORT },
      url: baseURL,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm --filter @swift-wing/api run start:billing-example',
      env: {
        APP_URL: billingURL,
        CLERK_PUBLISHABLE_KEY: clerkKey,
        HOST: '127.0.0.1',
        PORT: E2E_BILLING_API_PORT,
      },
      gracefulShutdown: stop,
      url: `${billingApiURL}/health`,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm run start',
      env: {
        API_URL: billingApiURL,
        APP_URL: billingURL,
        HOST: '127.0.0.1',
        PORT: E2E_BILLING_WEB_PORT,
      },
      url: billingURL,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm --filter @swift-wing/api run start:ads-example',
      env: {
        APP_URL: adsURL,
        CLERK_PUBLISHABLE_KEY: clerkKey,
        HOST: '127.0.0.1',
        PORT: E2E_ADS_API_PORT,
      },
      gracefulShutdown: stop,
      url: `${adsApiURL}/health`,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm run start',
      env: { API_URL: adsApiURL, APP_URL: adsURL, HOST: '127.0.0.1', PORT: E2E_ADS_WEB_PORT },
      url: adsURL,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm run start:leads-example',
      env: { E2E_LEADS_API_PORT },
      gracefulShutdown: stop,
      url: `${leadsApiURL}/health`,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm run start',
      env: {
        API_URL: leadsApiURL,
        APP_URL: leadsURL,
        HOST: '127.0.0.1',
        PORT: E2E_LEADS_WEB_PORT,
      },
      url: leadsURL,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm --filter @swift-wing/api run start:lists-example',
      env: { CLERK_PUBLISHABLE_KEY: clerkKey, HOST: '127.0.0.1', PORT: E2E_LISTS_API_PORT },
      gracefulShutdown: stop,
      url: `${listsApiURL}/health`,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
    {
      command: 'pnpm run start',
      env: {
        API_URL: listsApiURL,
        APP_URL: listsURL,
        HOST: '127.0.0.1',
        PORT: E2E_LISTS_WEB_PORT,
      },
      url: listsURL,
      reuseExistingServer: false,
      timeout: startTimeout,
    },
  ],
});
