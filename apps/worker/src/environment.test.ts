import { expect, test } from 'vitest';
import { readSettings } from './environment.ts';

const DATABASE_URL = 'postgres://swiftwing:swiftwing@127.0.0.1:1/swiftwing';

test('starts with lookups off and a local Temporal', () => {
  expect(readSettings({ DATABASE_URL, TREG_TOKEN: '' })).toEqual({
    databaseUrl: DATABASE_URL,
    temporal: { address: '127.0.0.1:7233', namespace: 'default' },
    dataSource: { mode: 'off' },
    signalDailyLimitMicros: 5_000_000,
    healthPort: undefined,
  });
});

test('reads what the checks of signals may spend in a day', () => {
  const read = (SIGNAL_DAILY_LIMIT_MICROS: string) =>
    readSettings({ DATABASE_URL, SIGNAL_DAILY_LIMIT_MICROS }).signalDailyLimitMicros;
  expect(read('250000')).toBe(250_000);
  expect(read('0')).toBe(0);
});

test('answers health checks only when it is given a port', () => {
  expect(readSettings({ DATABASE_URL, HEALTH_PORT: '3002' }).healthPort).toBe(3002);
});

test.each([
  [{}, 'DATABASE_URL'],
  [{ DATABASE_URL: 'mysql://localhost/swiftwing' }, 'DATABASE_URL'],
  [{ DATABASE_URL, TEMPORAL_ADDRESS: '' }, 'TEMPORAL_ADDRESS'],
  [{ DATABASE_URL, SIGNAL_DAILY_LIMIT_MICROS: '' }, 'SIGNAL_DAILY_LIMIT_MICROS'],
  [{ DATABASE_URL, SIGNAL_DAILY_LIMIT_MICROS: '-1' }, 'SIGNAL_DAILY_LIMIT_MICROS'],
  [{ DATABASE_URL, SIGNAL_DAILY_LIMIT_MICROS: '$5' }, 'SIGNAL_DAILY_LIMIT_MICROS'],
  [{ DATABASE_URL, HEALTH_PORT: '0' }, 'HEALTH_PORT'],
  [{ DATABASE_URL, TREG_MODE: 'live' }, 'TREG_TOKEN is required when TREG_MODE is live.'],
  [
    { DATABASE_URL, TREG_MODE: 'sample', NODE_ENV: 'production' },
    'TREG_MODE=sample is not allowed in production.',
  ],
])('refuses %j', (environment, message) => {
  expect(() => readSettings(environment)).toThrow(message);
});
