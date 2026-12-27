import { expect, test } from 'vitest';
import { readLoggedAddress } from './read-logged-address.ts';

test('the code of a sign-in never reaches the request log', () => {
  expect(readLoggedAddress('/connect/linkedin/callback?code=secret&state=secret')).toBe(
    '/connect/linkedin/callback',
  );
  expect(readLoggedAddress('/Connect/meta/callback.data?code=secret')).toBe(
    '/Connect/meta/callback.data',
  );
});

test('what people search for never reaches the request log', () => {
  expect(readLoggedAddress('/lists/1/rows?search=ada%40example.com')).toBe('/lists/1/rows');
  expect(readLoggedAddress('/ads')).toBe('/ads');
});
