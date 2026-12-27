import { expect, test } from 'vitest';
import { describeCredits, describePlan, describeRenewal } from './describe-credits.ts';

const credits = {
  monthly: 10_000,
  total: 10_000,
  left: 4347,
  used: 5653,
  next: 40_000,
  renewsOn: '2027-01-01',
};
const unlimited = { ...credits, monthly: null, total: null, left: null, next: null };

test('says how much is left, and draws its share of the total', () => {
  expect(describeCredits(credits)).toEqual({ label: '4,347 credits left', share: 0.4347 });
  expect(describeCredits({ ...credits, left: 1 }).label).toBe('1 credit left');
  expect(describeCredits({ ...credits, total: 20_000, left: 5000 }).share).toBe(0.25);
});

test('says when nothing is left, also with an allowance of zero', () => {
  const empty = { label: 'No credits left', share: 0 };

  expect(describeCredits({ ...credits, left: 0 })).toEqual(empty);
  expect(describeCredits({ ...credits, monthly: 0, total: 0, left: 0 })).toEqual(empty);
});

test('counts what is used when there is no monthly limit', () => {
  expect(describeCredits(unlimited)).toEqual({
    label: '5,653 credits used this month',
    share: null,
  });
});

test('names the day new credits arrive in UTC', () => {
  expect(describeRenewal(credits)).toBe('40,000 more arrive on 1 January.');
  expect(describeRenewal(unlimited)).toBe(
    'There is no monthly limit. Counting starts again on 1 January.',
  );
});

test('describes the month with and without a plan', () => {
  expect(describePlan({ credits, plan: { name: 'Growth' } })).toBe(
    'Growth, 10,000 credits a month',
  );
  expect(describePlan({ credits, plan: null })).toBe('10,000 credits a month');
  expect(describePlan({ credits: unlimited, plan: null })).toBe('No monthly limit');
});
