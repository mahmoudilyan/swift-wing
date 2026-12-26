import { expect, test } from 'vitest';
import { readPage } from './read-page.ts';

test.each([
  ['', 1],
  ['?page=3', 3],
  ['?page=0', 1],
  ['?page=-2', 1],
  ['?page=1.5', 1],
  ['?page=abc', 1],
])('reads the page from %j', (search, page) => {
  expect(readPage(new Request(`https://example.com/tables${search}`))).toBe(page);
});
