import { expect, test } from 'vitest';
import { findAppOrigin } from './app-origin.server.ts';

test('keeps only the origin of the public address', () => {
  expect(findAppOrigin({ APP_URL: 'https://swiftwing.example/app?from=mail' })).toBe(
    'https://swiftwing.example',
  );
});

test('has no origin without the setting', () => {
  expect(findAppOrigin({})).toBeNull();
});

test.each(['swiftwing.example', 'mailto:hello@swiftwing.example'])('refuses %s', (address) => {
  expect(() => findAppOrigin({ APP_URL: address })).toThrow('APP_URL');
});
