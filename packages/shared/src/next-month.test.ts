import { expect, test } from 'vitest';
import { lastDayOf, monthAfter, monthOf } from './next-month.ts';

test('counts months in UTC, across a year and in February', () => {
  expect(monthOf(new Date('2026-12-31T23:59:59.999Z'))).toBe('2026-12-01');
  expect(monthOf(new Date('2027-01-01T00:00:00+02:00'))).toBe('2026-12-01');
  expect(monthAfter('2026-12-01')).toBe('2027-01-01');
  expect(monthAfter('2027-01-01')).toBe('2027-02-01');
  expect(lastDayOf('2026-12-01')).toBe('2026-12-31');
  expect(lastDayOf('2028-02-01')).toBe('2028-02-29');
});
