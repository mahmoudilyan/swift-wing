import { expect, test } from 'vitest';
import { readBillingSettings, readWorkerBillingSettings } from './read-settings.ts';

const plan = {
  key: 'starter',
  name: 'Starter',
  monthlyCredits: 2500,
  priceId: 'price_starter',
  creditPriceId: 'price_starter_credits',
};
const stripe = {
  APP_URL: 'https://app.example.com/',
  STRIPE_SECRET_KEY: 'rk_test_example',
  STRIPE_WEBHOOK_SECRET: 'whsec_example',
  STRIPE_PORTAL_CONFIGURATION: 'bpc_example',
  STRIPE_PLANS: JSON.stringify({ plans: [plan] }),
};
const email = {
  APP_URL: 'http://localhost:5173',
  EMAIL_FROM: 'Swiftwing <hello@example.com>',
  SMTP_URL: 'smtp://user:password@smtp.example.com',
};

test('works without any of the settings', () => {
  expect(readBillingSettings({}, null)).toEqual({ billing: null, isEmailSetUp: false });
  expect(readBillingSettings({ STRIPE_SECRET_KEY: '' }, null).billing).toBeNull();
  expect(readWorkerBillingSettings({})).toEqual({
    appUrl: undefined,
    billing: null,
    clerkSecretKey: undefined,
    email: null,
  });
});

test('reads everything that belongs to payments and emails', () => {
  expect(readBillingSettings(stripe, 1_000_000)).toEqual({
    billing: {
      appUrl: 'https://app.example.com',
      isTaxOn: false,
      plans: { creditPriceWithoutPlanId: null, plans: [{ ...plan, retired: false }] },
      portalConfiguration: 'bpc_example',
      secretKey: 'rk_test_example',
      webhookSecret: 'whsec_example',
    },
    isEmailSetUp: false,
  });
  expect(readWorkerBillingSettings({ ...email, CLERK_SECRET_KEY: 'sk_test_example' })).toEqual({
    appUrl: 'http://localhost:5173',
    billing: null,
    clerkSecretKey: 'sk_test_example',
    email: { appUrl: 'http://localhost:5173', from: email.EMAIL_FROM, url: email.SMTP_URL },
  });
});

test.each([
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PORTAL_CONFIGURATION',
  'STRIPE_PLANS',
])('names %s when only that one is missing', (name) => {
  expect(() => readBillingSettings({ ...stripe, [name]: undefined }, 1_000_000)).toThrow(
    `Missing: ${name}`,
  );
});

test('needs a public address with https, except on this computer', () => {
  const read = (address: string | undefined) => () =>
    readBillingSettings({ ...stripe, APP_URL: address }, 1_000_000);

  expect(read(undefined)).toThrow('APP_URL is needed');
  expect(read('http://app.example.com')).toThrow('Use https');
  expect(read('http://127.0.0.1:4551')).not.toThrow();
  expect(() => readBillingSettings({ ...email, EMAIL_FROM: undefined }, null)).toThrow(
    'Missing: EMAIL_FROM',
  );
  expect(() => readWorkerBillingSettings(email)).toThrow('CLERK_SECRET_KEY');
});

test('refuses free credits that are not less than the smallest plan', () => {
  expect(() => readBillingSettings(stripe, 100_000_000)).toThrow(
    'DEFAULT_MONTHLY_ALLOWANCE_MICROS gives 10,000 free credits, which is not less than the Starter plan (2,500).',
  );
  expect(() => readBillingSettings(stripe, null)).toThrow(
    'DEFAULT_MONTHLY_ALLOWANCE_MICROS is missing',
  );
});

test.each([
  ['broken text', '{', 'not valid JSON'],
  ['no plan', '{"plans":[]}', 'plans'],
  ['one key twice', JSON.stringify({ plans: [plan, plan] }), 'same key'],
  [
    'one price twice',
    JSON.stringify({ plans: [plan, { ...plan, key: 'growth', monthlyCredits: 5000 }] }),
    'same price',
  ],
  [
    'a plan with fewer credits after a bigger one',
    JSON.stringify({
      plans: [
        plan,
        {
          ...plan,
          key: 'growth',
          monthlyCredits: 100,
          priceId: 'price_1',
          creditPriceId: 'price_2',
        },
      ],
    }),
    'more monthly credits',
  ],
])('refuses %s, and never prints a secret', (_name, plans, message) => {
  const read = () => readBillingSettings({ ...stripe, STRIPE_PLANS: plans }, 1_000_000);

  expect(read).toThrow(message);
  expect(read).not.toThrow(/rk_test_example|whsec_example/);
});
