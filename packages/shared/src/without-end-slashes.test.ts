import { expect, test } from 'vitest';
import { withoutEndSlashes } from './without-end-slashes.ts';

test.each([
  ['https://swiftwing.example', 'https://swiftwing.example'],
  ['https://swiftwing.example/app//', 'https://swiftwing.example/app'],
  ['///', ''],
  ['', ''],
])('takes the slashes off the end of %j', (address, expected) => {
  expect(withoutEndSlashes(address)).toBe(expected);
});

test('is quick with many slashes that are not at the end', () => {
  const address = `${'/'.repeat(1_000_000)}a`;
  const startedAt = performance.now();

  expect(withoutEndSlashes(address)).toBe(address);
  expect(performance.now() - startedAt).toBeLessThan(1000);
});
