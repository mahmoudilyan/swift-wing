import { expect, test } from 'vitest';
import { formatCount } from './format-count.ts';

test.each([
  [0, '0 rows'],
  [1, '1 row'],
  [1204, '1,204 rows'],
])('describes %i', (count, text) => {
  expect(formatCount(count, 'row')).toBe(text);
});
