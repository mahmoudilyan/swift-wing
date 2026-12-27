import { expect, test } from 'vitest';
import { isStripeAddress, isSameName, workspaceSettingsSchema } from './index.ts';

const valid = { name: 'Kestrel Robotics', runLimitMicros: 500_000, leadLimitMicros: null };

function isAccepted(change: Partial<Record<keyof typeof valid, unknown>>) {
  return workspaceSettingsSchema.safeParse({ ...valid, ...change }).success;
}

test('accepts whole credits within the limits, and no limit for one lead', () => {
  expect(isAccepted({})).toBe(true);
  expect(isAccepted({ runLimitMicros: 1_000_000_000, leadLimitMicros: 10_000_000 })).toBe(true);
});

test.each([0, 500, 1500, 1_000_001_000, null, 'abc'])('refuses %j for one run', (value) => {
  expect(isAccepted({ runLimitMicros: value })).toBe(false);
});

test('refuses a lead limit of nothing or too much, and an empty name', () => {
  expect(isAccepted({ leadLimitMicros: 0 })).toBe(false);
  expect(isAccepted({ leadLimitMicros: 10_001_000 })).toBe(false);
  expect(isAccepted({ name: '  ' })).toBe(false);
  expect(isAccepted({ name: 'a'.repeat(201) })).toBe(false);
});

test('compares a typed name exactly, apart from spaces around it and how accents are stored', () => {
  expect(isSameName(' Café ', 'Cafe\u0301')).toBe(true);
  expect(isSameName('café', 'Café')).toBe(false);
  expect(isSameName('', 'Café')).toBe(false);
});

test('follows only secure addresses of Stripe', () => {
  expect(isStripeAddress('https://checkout.stripe.com/c/pay/1')).toBe(true);
  expect(isStripeAddress('https://pay.stripe.com/invoice/1/pdf')).toBe(true);
  expect(isStripeAddress('http://checkout.stripe.com/')).toBe(false);
  expect(isStripeAddress('https://stripe.com.example.com/')).toBe(false);
  expect(isStripeAddress('https://notstripe.com/')).toBe(false);
});
