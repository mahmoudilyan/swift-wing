import { expect, test } from 'vitest';
import { usageMonth } from '../src/index.ts';

test.each([
  ['2026-12-31T23:59:59Z', '2026-12-01'],
  ['2027-01-01T00:00:00Z', '2027-01-01'],
  ['2027-01-01T01:00:00+02:00', '2026-12-01'],
])('puts %s in the month %s', (at, month) => {
  expect(usageMonth(new Date(at))).toBe(month);
});
