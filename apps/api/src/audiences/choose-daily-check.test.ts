import { expect, test } from 'vitest';
import { chooseDailyCheck } from './choose-daily-check.ts';

const at = new Date('2026-12-24T09:52:00Z');

test('checks later today when the time is still to come', () => {
  expect(chooseDailyCheck(at, () => 1060 / 1440)).toEqual({
    dailyMinute: 1060,
    nextCheckAt: new Date('2026-12-24T17:40:00Z'),
  });
});

test('checks tomorrow when the time has passed', () => {
  expect(chooseDailyCheck(at, () => 0)).toEqual({
    dailyMinute: 0,
    nextCheckAt: new Date('2026-12-25T00:00:00Z'),
  });
});

test('never leaves the day', () => {
  expect(chooseDailyCheck(at, () => 0.999_999).dailyMinute).toBe(1439);
});
