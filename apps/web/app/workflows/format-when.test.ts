import { expect, test } from 'vitest';
import { formatNext, formatWhen } from './format-when.ts';

const clock = { now: new Date('2026-12-27T11:00:00Z'), timeZone: 'Europe/Paris' };

test.each([
  ['2026-12-27T10:59:30Z', 'just now'],
  ['2026-12-27T11:00:20Z', 'just now'],
  ['2026-12-27T10:59:00Z', '1 minute ago'],
  ['2026-12-27T10:56:00Z', '4 minutes ago'],
  ['2026-12-27T05:00:00Z', '06:00 today'],
  ['2026-12-26T22:30:00Z', '26 Dec'],
  ['2026-12-26T23:30:00Z', '00:30 today'],
  ['2025-12-21T10:00:00Z', '21 Dec 2025'],
])('says when %s was', (at, words) => {
  expect(formatWhen(at, clock)).toBe(words);
});

test.each([
  ['2026-12-27T10:00:00Z', 'in a moment'],
  ['2026-12-27T13:00:00Z', 'at 14:00 today'],
  ['2026-12-28T07:00:00Z', '28 Dec, 08:00'],
])('says when %s will be', (at, words) => {
  expect(formatNext(at, clock)).toBe(words);
});
