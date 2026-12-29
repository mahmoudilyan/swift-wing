import { expect, test } from 'vitest';
import { findBodyProblem, isFromThisSite, isOutsideSessions } from './guard-request.server.ts';

const address = 'http://swiftwing.example/settings/plan';
const appOrigin = 'https://app.example';

function ask(headers: Record<string, string>, origin: string | null = null) {
  return isFromThisSite(new Request(address, { method: 'POST', headers }), { appOrigin: origin });
}

test('takes changes from its own pages', () => {
  expect(ask({ 'sec-fetch-site': 'same-origin', origin: 'https://swiftwing.example' })).toBe(true);
  expect(ask({ origin: 'http://swiftwing.example' })).toBe(true);
  expect(ask({})).toBe(true);
});

test('takes changes when a proxy ends the encryption or changes the host', () => {
  expect(ask({ origin: 'https://swiftwing.example' })).toBe(true);
  expect(ask({ origin: appOrigin }, appOrigin)).toBe(true);
});

test.each([
  { 'sec-fetch-site': 'cross-site' },
  { 'sec-fetch-site': 'same-site', origin: 'https://other.swiftwing.example' },
  { 'sec-fetch-site': 'cross-site', origin: 'http://swiftwing.example' },
  { origin: 'https://evil.example' },
  { origin: 'http://swiftwing.example:8080' },
  { origin: 'null' },
])('refuses changes from another website: %o', (headers) => {
  expect(ask(headers, appOrigin)).toBe(false);
});

test('limits what the web server keeps in memory', () => {
  const check = (pathname: string, headers: Record<string, string>) =>
    findBodyProblem(new Request(address, { method: 'POST', headers }), pathname)?.status;
  const megabytes = (count: number) => ({ 'content-length': String(count * 1024 * 1024) });

  expect(check('/workflows/commands', megabytes(5))).toBeUndefined();
  expect(check('/workflows/commands', megabytes(6))).toBe(413);
  expect(check('/lists/import', megabytes(25))).toBeUndefined();
  expect(check('/lists/123/import', megabytes(27))).toBe(413);
  expect(check('/workflows/commands', { 'transfer-encoding': 'chunked' })).toBe(411);
  expect(check('/lists', {})).toBeUndefined();
});

test('only the addresses for other websites and services have no session', () => {
  const outside = [
    '/collect',
    '/signals.js',
    '/webhooks/stripe',
    '/webhooks/calendly/1',
    '/health',
    '/ready',
  ];
  expect(outside.every(isOutsideSessions)).toBe(true);
  const others = [
    '/',
    '/collect/',
    '/collect.data',
    '/Collect',
    '/collections',
    '/health/',
    '/ready.data',
    '/signals',
    '/settings',
  ];
  expect(others.some(isOutsideSessions)).toBe(false);
});
