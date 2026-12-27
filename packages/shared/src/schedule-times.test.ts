import { expect, test } from 'vitest';
import { findLatestTime, findNextTime, findWaitEnd } from './schedule-times.ts';

const daily = (time: string) => ({ every: { unit: 'day' }, time }) as const;
const at = (text: string) => new Date(text);
const london = 'Europe/London';

function listNext(time: string, timeZone: string, from: string, count: number) {
  const times: string[] = [];
  let after = at(from);
  while (times.length < count) {
    after = findNextTime(daily(time), timeZone, after) ?? at('');
    times.push(after.toISOString());
  }
  return times;
}

test('keeps 06:00 local time over both clock changes', () => {
  expect(listNext('06:00', london, '2026-03-27T12:00:00Z', 3)).toEqual([
    '2026-03-28T06:00:00.000Z',
    '2026-03-29T05:00:00.000Z',
    '2026-03-30T05:00:00.000Z',
  ]);
  expect(listNext('06:00', london, '2026-10-23T12:00:00Z', 3)).toEqual([
    '2026-10-24T05:00:00.000Z',
    '2026-10-25T06:00:00.000Z',
    '2026-10-26T06:00:00.000Z',
  ]);
});

test('moves a time that does not exist to the next one that does', () => {
  expect(listNext('01:30', london, '2026-03-28T12:00:00Z', 2)).toEqual([
    '2026-03-29T01:00:00.000Z',
    '2026-03-30T00:30:00.000Z',
  ]);
  expect(listNext('02:30', 'America/New_York', '2026-03-07T12:00:00Z', 2)).toEqual([
    '2026-03-08T07:00:00.000Z',
    '2026-03-09T06:30:00.000Z',
  ]);
});

test('runs a time that exists twice once, the first time', () => {
  expect(listNext('01:30', london, '2026-10-24T12:00:00Z', 2)).toEqual([
    '2026-10-25T00:30:00.000Z',
    '2026-10-26T01:30:00.000Z',
  ]);
});

test.each([
  [{ unit: 'week', weekday: 1 }, '2026-12-28T06:00:00.000Z'],
  [{ unit: 'week', weekday: 7 }, '2026-12-27T06:00:00.000Z'],
  [{ unit: 'month', day: 1 }, '2027-01-01T06:00:00.000Z'],
  [{ unit: 'month', day: 'last' }, '2026-12-31T06:00:00.000Z'],
] as const)('finds the next time of %j', (every, expected) => {
  const next = findNextTime({ every, time: '15:00' }, 'Asia/Tokyo', at('2026-12-27T00:00:00Z'));

  expect(next?.toISOString()).toBe(expected);
});

test('finds the last day of February', () => {
  const lastDay = { every: { unit: 'month', day: 'last' }, time: '08:00' } as const;

  expect(findNextTime(lastDay, 'UTC', at('2028-02-01T00:00:00Z'))?.toISOString()).toBe(
    '2028-02-29T08:00:00.000Z',
  );
});

test('finds only the latest missed time', () => {
  expect(findLatestTime(daily('06:00'), london, at('2026-07-10T04:59:59Z'))?.toISOString()).toBe(
    '2026-07-09T05:00:00.000Z',
  );
  expect(findLatestTime(daily('06:00'), london, at('2026-07-10T05:00:00Z'))?.toISOString()).toBe(
    '2026-07-10T05:00:00.000Z',
  );
});

test('finds the end of a wait', () => {
  const monday = at('2026-12-28T08:00:01Z');
  const weekday = { kind: 'weekday', weekday: 1, time: '08:00' } as const;
  const date = { kind: 'date', date: '2027-01-04', time: '08:00' } as const;

  expect(findWaitEnd({ kind: 'duration', amount: 3, unit: 'days' }, monday, 'UTC')).toEqual(
    at('2026-12-31T08:00:01Z'),
  );
  expect(findWaitEnd(weekday, monday, 'UTC')).toEqual(at('2027-01-04T08:00:00Z'));
  expect(findWaitEnd(weekday, at('2026-12-28T07:59:00Z'), 'UTC')).toEqual(
    at('2026-12-28T08:00:00Z'),
  );
  expect(findWaitEnd(date, monday, 'America/New_York')).toEqual(at('2027-01-04T13:00:00Z'));
});
