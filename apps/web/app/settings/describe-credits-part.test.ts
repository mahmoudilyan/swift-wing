import type { Billing } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { billingExample } from '../../tests/billing-example.ts';
import {
  describeBought,
  describeCreditsNote,
  describeUsed,
  listCreditParts,
} from './describe-credits-part.ts';

const { credits } = billingExample;

test('names each thing credits were spent on, as wide as its share', () => {
  const parts = listCreditParts(credits);
  expect(parts.map(({ label, share }) => [label, Math.round(share * 880)])).toEqual([
    ['Lookups', 277],
    ['People from search', 141],
    ['Company lists', 67],
    ['Signals', 12],
  ]);
});

test('all uses together fill the bar once more than the total is used', () => {
  const over = { total: 1000, used: 1200, lookups: 900, search: 150, companies: 90, signals: 60 };
  const shares = listCreditParts({ ...credits, ...over }).map(({ share }) => share);
  expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
});

test('nothing used draws an empty bar', () => {
  const none = { total: 0, used: 0, lookups: 0, search: 0, companies: 0, signals: 0 };
  const parts = listCreditParts({ ...credits, ...none });
  expect(parts.every(({ share }) => share === 0)).toBe(true);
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
