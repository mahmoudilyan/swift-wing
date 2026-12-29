import { expect, test } from 'vitest';
import { environmentSchema } from '../../apps/api/src/environment.ts';
import { readSettings } from '../../apps/worker/src/environment.ts';
import {
  readBillingSettings,
  readWorkerBillingSettings,
} from '../../packages/billing/src/read-settings.ts';
import { readConnectionSettings } from '../../packages/connections/src/platform-settings.ts';
import { readWebhookSettings } from '../../packages/connections/src/webhook/webhook-settings.ts';
import { parseEnvironment } from '../../packages/shared/src/parse-environment.ts';
import { storePaceSchema } from '../../packages/shared/src/store-pace.ts';
import {
  composeText,
  exampleSettings,
  exampleText,
  openCompose,
  resolveCompose,
} from './read-compose.ts';

const { networks, services } = openCompose();
const secretNames = /KEY|PASSWORD|SECRET|TOKEN|SMTP_URL/;
const readElsewhere = ['NODE_ENV'];
const otherAddresses = /^(CALENDLY|GOOGLE|HUBSPOT|LINKEDIN|META|SLACK)_\w*URL$/;

function findService(name: string) {
  const service = services[name];
  if (service === undefined) {
    throw new Error(`The service ${name} is missing`);
  }
  return service;
}

function readEnvironment(name: string): NodeJS.ProcessEnv {
  const given = Object.entries(findService(name).environment);
  return Object.fromEntries(given.map(([key, value]) => [key, value ?? undefined]));
}

function recordNames(environment: NodeJS.ProcessEnv, read: (watched: NodeJS.ProcessEnv) => void) {
  const names = new Set<string>();
  read(
    new Proxy(environment, {
      get: (target, name) => {
        names.add(String(name));
        return target[String(name)];
      },
    }),
  );
  return [...names].filter(
    (name) => /^[A-Z_]+$/.test(name) && !readElsewhere.includes(name) && !otherAddresses.test(name),
  );
}

test('opens only the ports of the web', () => {
  const open = Object.entries(services).flatMap(([name, { ports }]) =>
    ports.map(({ protocol, published }) => `${name} ${published}/${protocol}`),
  );

  expect(open).toEqual(['caddy 80/tcp', 'caddy 443/tcp', 'caddy 443/udp']);
});

test('keeps Postgres and Temporal away from the internet and from the web app', () => {
  const reachable = (name: string) => Object.keys(findService(name).networks);

  expect(networks['data']?.internal).toBe(true);
  expect(reachable('postgres')).toEqual(['data']);
  expect(reachable('temporal')).toEqual(['data']);
  expect(reachable('web').toSorted()).toEqual(['private', 'public']);
  expect(reachable('api')).not.toContain('public');
});

test.each([
  [
    'api',
    (environment: NodeJS.ProcessEnv) => {
      const settings = parseEnvironment(environmentSchema, environment);
      readBillingSettings(environment, settings.DEFAULT_MONTHLY_ALLOWANCE_MICROS ?? null);
      readConnectionSettings(environment);
      readWebhookSettings(environment);
    },
  ],
  [
    'worker',
    (environment: NodeJS.ProcessEnv) => {
      readSettings(environment);
      readWorkerBillingSettings(environment);
      readConnectionSettings(environment);
      readWebhookSettings(environment);
      parseEnvironment(storePaceSchema, environment);
    },
  ],
])('gives the %s every setting it reads, with a value it accepts', (name, read) => {
  const environment = readEnvironment(name);

  const names = recordNames({ ...environment, NODE_ENV: 'production' }, read);

  expect(names).toContain('DATABASE_URL');
  expect(names.filter((setting) => !(setting in environment))).toEqual([]);
});

test('gives the web app its settings', () => {
  expect(readEnvironment('web')).toMatchObject({
    API_URL: 'http://api:3001',
    APP_URL: 'https://swiftwing.example',
    CLERK_SECRET_KEY: 'sk_live_example',
    HOST: '0.0.0.0',
    PORT: '3000',
    PRIVACY_URL: 'https://swiftwing.example/privacy',
    TERMS_URL: 'https://swiftwing.example/terms',
  });
  expect(findService('web').build?.args).toEqual({ VITE_CLERK_PUBLISHABLE_KEY: 'pk_live_example' });
});

test('has no default for a secret and gives no value for one in the example', () => {
  const defaults = [...composeText.matchAll(/\$\{(\w+):?-/g)].map(([, name]) => name);
  const written = [...exampleText.matchAll(/^(?:# )?(\w+)=(.+)$/gm)].map(([, name = '']) => name);

  expect(defaults.filter((name) => name !== 'IMAGE_PREFIX')).toEqual([]);
  expect(written.filter((name) => secretNames.test(name))).toEqual([]);
});

const required = [...exampleText.matchAll(/^(\w+)=/gm)].map(([, name = '']) => name);

test.each(required)('does not start without %s, and names it', (name) => {
  const { compose, problem } = resolveCompose({ ...exampleSettings, [name]: '' });

  expect(compose).toBeNull();
  expect(problem).toContain(`Set ${name} in deploy/.env`);
});

test('gives the backup neither the key of the connections nor any key of a customer', () => {
  const names = Object.keys(findService('backup').environment);

  expect(names.filter((name) => secretNames.test(name)).toSorted()).toEqual([
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'PGPASSWORD',
    'RESTIC_PASSWORD',
    'SMTP_URL',
  ]);
});

test('gives the backup time to end a cut off one and to send the email', () => {
  expect(findService('backup')).toMatchObject({
    stop_grace_period: '3m0s',
    stop_signal: 'SIGTERM',
  });
});

test('pins every image, and uses one version of Temporal', () => {
  const versions = Object.fromEntries(
    Object.entries(services).map(([name, { image }]) => [name, image.split(':')[1]]),
  );

  expect(Object.values(versions)).not.toContain(undefined);
  expect(Object.values(versions)).not.toContain('latest');
  expect(versions['temporal']).toMatch(/^\d+\.\d+\.\d+$/);
  expect(versions['temporal-tools']).toBe(versions['temporal']);
  expect(versions['migrate']).toBe(versions['api']);
});
