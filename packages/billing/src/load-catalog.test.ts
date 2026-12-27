import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createStripe } from './create-stripe.ts';
import { createCatalog } from './load-catalog.ts';
import { fakeSecretKey, startFakeStripe } from './testing/index.ts';

const fake = await startFakeStripe({
  plans: [
    { key: 'starter', name: 'Starter', monthlyCredits: 100, monthlyPrice: 900, creditPrice: 50 },
    { key: 'growth', name: 'Growth', monthlyCredits: 200, monthlyPrice: 1500, creditPrice: 40 },
  ],
});
const stripe = createStripe(fakeSecretKey, fake.server);
const log = vi.fn();
const clock = { ms: 0 };
const open = () => createCatalog({ log, plans: fake.planSettings, stripe }, () => clock.ms);
const starter = fake.store.prices.get('price_starter');
const growthCredits = fake.store.prices.get('price_growth_credits');
if (starter === undefined || growthCredits === undefined) {
  throw new Error('The prices are missing');
}
const before = { ...starter };
const creditsBefore = { ...growthCredits };

afterAll(() => fake.stop());

beforeEach(() => {
  Object.assign(starter, before);
  Object.assign(growthCredits, creditsBefore);
  fake.recover();
  fake.requests.length = 0;
  log.mockClear();
});

test('reads the prices once for 10 minutes, also for parallel requests', async () => {
  const { load, peek } = open();
  const [catalog] = await Promise.all([load(), load(), peek()]);

  expect(catalog).toMatchObject({
    currency: 'usd',
    plans: [
      { key: 'starter', monthlyPrice: 900, creditPrice: 50 },
      { key: 'growth', monthlyPrice: 1500, creditPrice: 40 },
    ],
    creditPriceWithoutPlan: null,
  });
  await load();
  expect(fake.requests).toHaveLength(4);
  clock.ms += 10 * 60_000;
  await load();
  expect(fake.requests).toHaveLength(8);
});

test.each([
  ['an archived price', { active: false }],
  [
    'a yearly price',
    { recurring: { interval: 'year', interval_count: 1, usage_type: 'licensed' } },
  ],
  [
    'a metered price',
    { recurring: { interval: 'month', interval_count: 1, usage_type: 'metered' } },
  ],
  ['a one-time price', { recurring: null }],
  ['a price in tiers', { billing_scheme: 'tiered', unit_amount: null }],
  ['a free plan', { unit_amount: 0 }],
  ['a price above that of the next plan', { unit_amount: 1500 }],
  ['another currency', { currency: 'eur' }],
])('does not accept %s, and says why in the log', async (_name, change) => {
  Object.assign(starter, change);
  const { load, peek } = open();

  await expect(load()).rejects.toMatchObject({ code: 'billing_unreachable' });
  expect(JSON.stringify(log.mock.calls)).toMatch(/starter|growth|currency/);
  fake.requests.length = 0;
  expect(await peek()).toBeUndefined();
  expect(fake.requests).toEqual([]);
});

test('does not accept a monthly price for credits', async () => {
  Object.assign(growthCredits, { recurring: before.recurring });

  await expect(open().load()).rejects.toMatchObject({ code: 'billing_unreachable' });
});
