import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4317';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'light', use: { ...devices['Desktop Chrome'], colorScheme: 'light' } },
    { name: 'dark', use: { ...devices['Desktop Chrome'], colorScheme: 'dark' } },
  ],
  webServer: {
    command: 'pnpm run start',
    env: { HOST: '127.0.0.1', PORT: '4317' },
    url: baseURL,
    reuseExistingServer: false,
  },
});
