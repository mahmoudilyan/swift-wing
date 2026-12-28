import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import type { PlaywrightTestConfig } from '@playwright/test';
import { chooseGroups } from './tests/choose-groups.ts';

type Server = Extract<PlaywrightTestConfig['webServer'], { command: string }>;
type Project = NonNullable<PlaywrightTestConfig['projects']>[number];

const environmentFile = join(import.meta.dirname, '.env.local');
if (existsSync(environmentFile)) {
  process.loadEnvFile(environmentFile);
}

const environment = process.env;
const clerkKey = environment['VITE_CLERK_PUBLISHABLE_KEY'] ?? '';
const host = '127.0.0.1';

const testsOf = (area: string) => `**/e2e/${area}/*.spec.ts`;
const areaTests = ['ads', 'billing', 'leads', 'lists', 'signals', 'workflows'].map(testsOf);

function serve(command: string, port: string, path: string, env: Record<string, string>): Server {
  return {
    command,
    env: { HOST: host, PORT: port, ...env },
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    reuseExistingServer: false,
    timeout: 180_000,
    url: `http://${host}:${port}${path}`,
  };
}

function openGroup(prefix: string, defaults: { api: string; web: string }) {
  const api = environment[`${prefix}_API_PORT`] ?? defaults.api;
  const web = environment[`${prefix}_WEB_PORT`] ?? defaults.web;
  const baseURL = `http://${host}:${web}`;
  return {
    baseURL,
    serveApi: (command: string, env: Record<string, string> = {}) =>
      serve(command, api, '/health', {
        APP_URL: baseURL,
        CLERK_PUBLISHABLE_KEY: clerkKey,
        ...env,
      }),
    web: serve('pnpm run start', web, '', {
      API_URL: `http://${host}:${api}`,
      APP_URL: baseURL,
    }),
  };
}

const app = openGroup('E2E', { api: '4318', web: '4317' });
const billing = openGroup('E2E_BILLING', { api: '4328', web: '4327' });
const lists = openGroup('E2E_LISTS', { api: '4338', web: '4337' });
const leads = openGroup('E2E_LEADS', { api: '4348', web: '4347' });
const ads = openGroup('E2E_ADS', { api: '4358', web: '4357' });

const startApi = (script: string) => `pnpm --filter @swift-wing/api run start:${script}`;

function onlyArea(name: string, areas: string[], use: Project['use']): Project {
  return {
    name,
    dependencies: ['clerk'],
    fullyParallel: false,
    testMatch: areas.map(testsOf),
    use: { ...devices['Desktop Chrome'], ...use },
    workers: 1,
  };
}

const groups = chooseGroups(
  {
    app: {
      projects: [
        { name: 'desktop', device: 'Desktop Chrome' },
        { name: 'phone', device: 'Pixel 7' },
      ].map(({ name, device }) => ({
        name,
        dependencies: ['clerk'],
        testIgnore: areaTests,
        use: { ...devices[device], baseURL: app.baseURL },
      })),
      servers: [
        app.serveApi(startApi('disposable'), { DEFAULT_MONTHLY_ALLOWANCE_MICROS: '10000000' }),
        app.web,
      ],
    },
    billing: {
      projects: [onlyArea('billing', ['billing'], { baseURL: billing.baseURL })],
      servers: [billing.serveApi(startApi('billing-example')), billing.web],
    },
    ads: {
      projects: [onlyArea('ads', ['ads'], { baseURL: ads.baseURL, timezoneId: 'Europe/Berlin' })],
      servers: [ads.serveApi(startApi('ads-example')), ads.web],
    },
    leads: {
      projects: [onlyArea('leads', ['leads', 'signals', 'workflows'], { baseURL: leads.baseURL })],
      servers: [leads.serveApi('pnpm run start:leads-example'), leads.web],
    },
    lists: {
      projects: [onlyArea('lists', ['lists'], { baseURL: lists.baseURL })],
      servers: [lists.serveApi(startApi('lists-example')), lists.web],
    },
  },
  environment['E2E_GROUPS'],
);

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  fullyParallel: true,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: groups[0]?.projects[0]?.use?.baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'clerk', testMatch: 'clerk.setup.ts' },
    ...groups.flatMap(({ projects }) => projects),
  ],
  webServer: groups.flatMap(({ servers }) => servers),
});
