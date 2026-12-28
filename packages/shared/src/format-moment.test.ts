import { expect, test } from 'vitest';
import { formatLookupTime, formatMoment } from './format-moment.ts';

const now = new Date('2026-12-27T12:00:00Z');

test.each([
  ['2026-12-23T16:05:00Z', 'UTC', '23 Dec, 16:05'],
  ['2025-12-23T16:05:00Z', 'UTC', '23 Dec 2025, 16:05'],
  ['2026-09-03T00:00:00Z', 'UTC', '3 Sep, 00:00'],
  ['2025-12-31T23:30:00Z', 'Europe/Berlin', '1 Jan, 00:30'],
])('writes %s in %s as %s', (at, timeZone, text) => {
  expect(formatMoment(new Date(at), { now, timeZone })).toBe(text);
});

test.each([
  [0, '0.0 s'],
  [2900, '2.9 s'],
  [59_940, '59.9 s'],
  [59_960, '1 min 0 s'],
  [72_000, '1 min 12 s'],
])('writes %d milliseconds as %s', (milliseconds, text) => {
  expect(formatLookupTime(milliseconds)).toBe(text);
});
