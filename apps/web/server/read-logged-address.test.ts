import { expect, test } from 'vitest';
import { readLoggedAddress } from './read-logged-address.ts';

test('the code of a sign-in never reaches the request log', () => {
  expect(readLoggedAddress('/connect/linkedin/callback?code=secret&state=secret')).toBe(
    '/connect/linkedin/callback',
  );
  expect(readLoggedAddress('/Connect/meta/callback.data?code=secret')).toBe(
    '/Connect/meta/callback.data',
  );
  expect(readLoggedAddress('/ads?platform=meta')).toBe('/ads?platform=meta');
});
