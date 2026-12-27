import { expect, test } from 'vitest';
import { formatChanged } from './format-changed.ts';

const now = new Date('2026-12-27T14:30:00Z');

test.each([
  ['2026-12-27T14:29:01Z', 'Just now'],
  ['2026-12-27T14:31:00Z', 'Just now'],
  ['2026-12-27T14:29:00Z', '1 min ago'],
  ['2026-12-27T13:30:01Z', '59 min ago'],
  ['2026-12-27T13:05:00Z', '14:05'],
  ['2026-12-26T23:10:00Z', '00:10'],
  ['2026-12-26T22:50:00Z', '26 Dec'],
  ['2026-09-03T10:00:00Z', '3 Sep'],
  ['2025-12-23T10:00:00Z', '23 Dec 2025'],
])('writes %s as %s for a reader in Berlin', (changedAt, words) => {
  expect(formatChanged(new Date(changedAt), { now, timeZone: 'Europe/Berlin' })).toBe(words);
});
