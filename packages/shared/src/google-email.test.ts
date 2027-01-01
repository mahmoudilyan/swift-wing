import { expect, test } from 'vitest';
import { toGoogleEmail } from './google-email.ts';

test.each([
  ['a.da+shop@gmail.com', 'ada@gmail.com'],
  ['a.da@googlemail.com', 'ada@googlemail.com'],
  ['a.da+shop@acme.com', 'a.da+shop@acme.com'],
  ['+shop@gmail.com', undefined],
  ['gmail.com', undefined],
  ['ada', 'ada'],
])('reads %s as %s', (given, expected) => {
  expect(toGoogleEmail(given)).toBe(expected);
});
