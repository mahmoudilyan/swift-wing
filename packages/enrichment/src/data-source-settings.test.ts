import { parseEnvironment } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { dataSourceEnvironmentSchema, decideDataKind } from './data-source-settings.ts';

const parse = (environment: NodeJS.ProcessEnv) =>
  parseEnvironment(dataSourceEnvironmentSchema, environment);

test('turns lookups off without settings', () => {
  expect(parse({})).toEqual({ mode: 'off' });
  expect(parse({ TREG_MODE: '', TREG_TOKEN: ' ' })).toEqual({ mode: 'off' });
  expect(parse({ TREG_MODE: 'off', TREG_TOKEN: 'secret' })).toEqual({ mode: 'off' });
});

test('goes live with a token', () => {
  expect(parse({ TREG_TOKEN: 'secret' })).toEqual({
    mode: 'live',
    token: 'secret',
    url: 'https://treg.to',
    organizationId: null,
  });
  expect(
    parse({
      NODE_ENV: 'production',
      TREG_MODE: 'live',
      TREG_TOKEN: 'secret',
      TREG_URL: 'http://localhost:4000',
      TREG_ORG_ID: 'org',
    }),
  ).toEqual({ mode: 'live', token: 'secret', url: 'http://localhost:4000', organizationId: 'org' });
});

test('uses sample data only when asked', () => {
  expect(parse({ TREG_MODE: 'sample' })).toEqual({ mode: 'sample' });
});

test.each([
  [{ TREG_MODE: 'live' }, 'TREG_TOKEN is required when TREG_MODE is live.'],
  [
    { TREG_MODE: 'sample', TREG_TOKEN: 'secret' },
    'Remove TREG_TOKEN or TREG_MODE=sample. They cannot be used together.',
  ],
  [
    { TREG_MODE: 'sample', NODE_ENV: 'production' },
    'TREG_MODE=sample is not allowed in production.',
  ],
  [{ TREG_MODE: 'test' }, 'TREG_MODE'],
  [{ TREG_TOKEN: 'secret', TREG_URL: 'http://treg.example' }, 'TREG_URL must start with https://.'],
  [{ TREG_TOKEN: 'secret', TREG_URL: 'treg' }, 'TREG_URL must start with https://.'],
  [
    { TREG_TOKEN: 'secret', TREG_URL: 'https://ada:pass@treg.example' },
    'TREG_URL must not contain a user name or password.',
  ],
])('refuses %j', (environment, message) => {
  expect(() => parse(environment)).toThrow(message);
});

test('never prints the token', () => {
  expect(() => parse({ TREG_TOKEN: 'my secret\nvalue' })).toThrow(
    /^(?![^]*secret)[^]*TREG_TOKEN contains characters that are not allowed\./,
  );
});

test.each([
  ['live', null, false, { result: 'claimed', dataKind: 'live' }],
  ['sample', null, false, { result: 'claimed', dataKind: 'sample' }],
  ['off', null, false, { result: 'claimed', dataKind: null }],
  ['off', 'sample', false, { result: 'claimed', dataKind: 'sample' }],
  ['off', null, true, { result: 'claimed', dataKind: 'live' }],
  ['live', 'live', true, { result: 'claimed', dataKind: 'live' }],
  ['live', 'sample', true, { result: 'holds_sample' }],
  ['sample', 'live', false, { result: 'holds_live' }],
  ['sample', null, true, { result: 'holds_live' }],
] as const)('in mode %s a %s database is %j', (mode, dataKind, hasPaidRecords, decision) => {
  expect(decideDataKind({ mode, dataKind, hasPaidRecords })).toEqual(decision);
});
