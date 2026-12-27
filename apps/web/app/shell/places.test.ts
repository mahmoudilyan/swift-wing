import { expect, test } from 'vitest';
import { isAtPlace } from './places.ts';

test.each([
  ['/lists', '/lists', true],
  ['/lists/1/import', '/lists', true],
  ['/listsandmore', '/lists', false],
  ['/', '/lists', false],
  ['/more', '/settings', false],
])('%s is at %s: %s', (pathname, address, expected) => {
  expect(isAtPlace(pathname, address)).toBe(expected);
});
