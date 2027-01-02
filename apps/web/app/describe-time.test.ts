import { expect, test } from 'vitest';
import {
  describeAge,
  describeDailyTime,
  describeFullDay,
  describeLongDay,
  describeMoment,
  describeShortDay,
} from './describe-time.ts';

const moments = { now: new Date('2026-12-26T17:30:00Z'), timeZone: 'Europe/Berlin' };

test.each([
  ['2026-12-26T17:30:20Z', 'Just now'],
  ['2026-12-26T17:29:01Z', 'Just now'],
  ['2026-12-26T17:29:00Z', '1 minute ago'],
  ['2026-12-26T17:25:00Z', '5 minutes ago'],
  ['2026-12-26T16:30:00Z', '1 hour ago'],
  ['2026-12-25T17:31:00Z', '23 hours ago'],
  ['2026-12-25T17:30:00Z', '25 Dec'],
  ['2025-12-24T10:00:00Z', '24 Dec 2025'],
])('%s was %s', (at, words) => {
  expect(describeAge(at, moments)).toBe(words);
});

test.each([
  ['2026-12-26T16:40:00Z', 'Today, 17:40'],
  ['2026-12-25T23:10:00Z', 'Today, 00:10'],
  ['2026-12-25T16:40:00Z', 'Yesterday, 17:40'],
  ['2026-12-19T08:52:00Z', '19 Dec, 09:52'],
  ['2025-12-19T08:52:00Z', '19 Dec 2025, 09:52'],
])('%s is shown as %s', (at, words) => {
  expect(describeMoment(at, moments)).toBe(words);
});

test('days are those of the person who looks', () => {
  const at = '2026-12-23T23:30:00Z';
  expect(describeLongDay(at, moments)).toBe('24 December');
  expect(describeShortDay(at, { ...moments, timeZone: 'UTC' })).toBe('23 Dec');
});

test('the daily check is told in the time of the person who looks', () => {
  expect(describeDailyTime(1000, moments)).toBe('Every day at 17:40');
  expect(describeDailyTime(1420, moments)).toBe('Every day at 00:40');
});

test('a day in a letter always has its year', () => {
  expect(describeFullDay(moments.now, 'Europe/Berlin')).toBe('26 December 2026');
  expect(describeFullDay(new Date('2026-12-31T23:30:00Z'), 'Europe/Berlin')).toBe('1 January 2027');
});
