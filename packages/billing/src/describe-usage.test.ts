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
    ...{ total: 1000, left: 600, used: 400, boughtLeft: 0 },
    ...{ lookups: 200, search: 100, companies: 60, signals: 40 },
  });
});

test('the parts never add up to more than what was used', () => {
  const parts = { searchSpentMicros: 500, companySpentMicros: 500, signalSpentMicros: 500 };
  const usage = describeUsage({ ...credits, ...parts, spentMicros: 1500 });
  expect(usage).toMatchObject({ used: 2, search: 1, companies: 1, signals: 0, lookups: 0 });
});
