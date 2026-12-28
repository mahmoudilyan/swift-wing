import type { LatestSignal } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeLatestSignal } from './describe-latest-signal.ts';

const moments = { now: new Date('2026-12-28T12:00:00.000Z'), timeZone: 'UTC' };
const pricing: LatestSignal = {
  hitId: '0193b4c0-0009-7000-8000-000000000001',
  happenedAt: '2026-12-28T11:51:00.000Z',
  facts: { kind: 'page_viewed', path: '/pricing', title: 'Pricing', times: 1, withinDays: 7 },
};

test.each([
  ['2026-12-28T11:59:50.000Z', 'Viewed Pricing, just now'],
  ['2026-12-28T11:51:00.000Z', 'Viewed Pricing, 9 min ago'],
  ['2026-12-28T08:00:00.000Z', 'Viewed Pricing, today'],
  ['2026-12-27T08:00:00.000Z', 'Viewed Pricing, yesterday'],
  ['2026-12-22T08:00:00.000Z', 'Viewed Pricing, 22 Dec'],
  ['2025-12-22T08:00:00.000Z', 'Viewed Pricing, 22 Dec 2025'],
])('says what happened and when: %s', (happenedAt, words) => {
  expect(describeLatestSignal({ ...pricing, happenedAt }, moments)).toBe(words);
});

test('says nothing for a lead without a signal', () => {
  expect(describeLatestSignal(null, moments)).toBe('');
});
