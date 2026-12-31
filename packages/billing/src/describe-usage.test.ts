import type { Credits } from '@swift-wing/database';
import { expect, test } from 'vitest';
import { describeUsage } from './describe-usage.ts';

const credits: Credits = {
  freeMicros: 1_000_000,
  monthlyMicros: 1_000_000,
  boughtMicros: 0,
  allowanceMicros: 1_000_000,
  spentMicros: 400_000,
  reservedMicros: 0,
  searchSpentMicros: 100_000,
  companySpentMicros: 60_000,
  signalSpentMicros: 40_000,
};

test('names what people, company lists and signals cost, and leaves the rest to lookups', () => {
  expect(describeUsage(credits)).toEqual({
    ...{ total: 100, left: 60, used: 40, boughtLeft: 0 },
    ...{ lookups: 20, search: 10, companies: 6, signals: 4 },
  });
});

test('the parts never add up to more than what was used', () => {
  const parts = { searchSpentMicros: 500, companySpentMicros: 500, signalSpentMicros: 500 };
  const usage = describeUsage({ ...credits, ...parts, spentMicros: 1500 });
  expect(usage).toMatchObject({
    used: 0.2,
    search: 0.1,
    companies: 0.1,
    signals: 0,
    lookups: 0,
  });
});

test('counts tenths of a credit exactly', () => {
  const parts = { searchSpentMicros: 1000, companySpentMicros: 2000, signalSpentMicros: 0 };
  expect(describeUsage({ ...credits, ...parts, spentMicros: 9000 })).toMatchObject({
    ...{ left: 99.1, used: 0.9, search: 0.1, companies: 0.2, lookups: 0.6 },
  });
});
