import { expect, test } from 'vitest';
import { readSettings } from './environment.ts';

const DATABASE_URL = 'postgres://swiftwing:swiftwing@127.0.0.1:1/swiftwing';

test('starts with lookups off and a local Temporal', () => {
  expect(readSettings({ DATABASE_URL, TREG_TOKEN: '' })).toEqual({
    databaseUrl: DATABASE_URL,
    temporal: { address: '127.0.0.1:7233', namespace: 'default' },
    dataSource: { mode: 'off' },
    healthPort: undefined,
  });
});

test('answers health checks only when it is given a port', () => {
  expect(readSettings({ DATABASE_URL, HEALTH_PORT: '3002' }).healthPort).toBe(3002);
});

test.each([
  [{}, 'DATABASE_URL'],
  [{ DATABASE_URL: 'mysql://localhost/swiftwing' }, 'DATABASE_URL'],
  [{ DATABASE_URL, TEMPORAL_ADDRESS: '' }, 'TEMPORAL_ADDRESS'],
  [{ DATABASE_URL, HEALTH_PORT: '0' }, 'HEALTH_PORT'],
  [{ DATABASE_URL, TREG_MODE: 'live' }, 'TREG_TOKEN is required when TREG_MODE is live.'],
  [
    { DATABASE_URL, TREG_MODE: 'sample', NODE_ENV: 'production' },
    'TREG_MODE=sample is not allowed in production.',
  ],
])('refuses %j', (environment, message) => {
  expect(() => readSettings(environment)).toThrow(message);
});
