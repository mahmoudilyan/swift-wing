import type { Billing } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { billingExample } from '../../tests/billing-example.ts';
import {
  describeBought,
  describeCreditsNote,
  describeUsed,
  measureCredits,
} from './describe-credits-part.ts';

const { credits } = billingExample;

test('the bar shows 277 and 220 of 880 pixels', () => {
  const shares = measureCredits(credits);

  expect(Math.round(shares.lookups * 880)).toBe(277);
  expect(Math.round(shares.search * 880)).toBe(220);
});

test('both kinds of use fill the bar once more than the total is used', () => {
  const { lookups, search } = measureCredits({
    ...credits,
    total: 1000,
    used: 1200,
    lookups: 900,
    search: 300,
  });

  expect(lookups + search).toBe(1);
});

test('nothing used draws an empty bar', () => {
  expect(measureCredits({ ...credits, total: 0, used: 0, lookups: 0, search: 0 })).toEqual({
    lookups: 0,
    search: 0,
  });
});

const unlimited = { ...credits, total: null, left: null, next: null, free: null };

test.each<[string, Partial<Billing>, string]>([
  ['a normal month', {}, '10,000 more arrive on 1 January.'],
  ['nothing next month', { credits: { ...credits, next: 0 } }, 'No credits arrive on 1 January.'],
  [
    'an unpaid new month',
    { status: 'renewing' },
    'Your December credits arrive when the payment goes through, usually within minutes.',
  ],
  [
    'no credits left',
    { credits: { ...credits, left: 0 } },
    'Runs and workflows wait. They carry on by themselves once there are credits.',
  ],
  ['no limit', { credits: unlimited }, 'This workspace has no monthly limit.'],
  [
    'no limit on this server',
    { credits: unlimited, setup: 'not_set_up' },
    'There is no monthly limit on this server.',
  ],
])('the note explains %s', (_, change, note) => {
  expect(describeCreditsNote({ ...billingExample, ...change })).toBe(note);
});

test('says how many credits were bought', () => {
  expect(describeBought(credits)).toBeNull();
  expect(describeBought({ ...credits, boughtLeft: 4000 })).toBe(
    "4,000 of the credits left were bought. They don't expire.",
  );
  expect(describeBought({ ...credits, boughtLeft: 4347 })).toBe(
    "All of the credits left were bought. They don't expire.",
  );
});

test('says only what was used when there is no limit', () => {
  expect(describeUsed(unlimited)).toEqual({ title: '5,653 used', note: null });
  expect(describeUsed(credits)).toEqual({ title: '4,347 left', note: '5,653 of 10,000 used' });
});
