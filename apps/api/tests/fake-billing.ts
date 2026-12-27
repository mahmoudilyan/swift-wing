import type { BillingSettings } from '@swift-wing/billing';
import { fakeSecretKey, fakeWebhookSecret } from '@swift-wing/billing/testing';
import type { FakePlan, FakeStripe } from '@swift-wing/billing/testing';

export const planExamples: FakePlan[] = [
  { key: 'starter', name: 'Starter', monthlyCredits: 2500, monthlyPrice: 4900, creditPrice: 2400 },
  {
    key: 'growth',
    name: 'Growth',
    monthlyCredits: 10_000,
    monthlyPrice: 14_900,
    creditPrice: 1800,
  },
  { key: 'scale', name: 'Scale', monthlyCredits: 40_000, monthlyPrice: 39_900, creditPrice: 1200 },
];

export function fakeBilling(
  { planSettings }: Pick<FakeStripe, 'planSettings'>,
  appUrl = 'https://app.example.com',
): BillingSettings {
  return {
    appUrl,
    isTaxOn: false,
    plans: planSettings,
    portalConfiguration: 'bpc_fake',
    secretKey: fakeSecretKey,
    webhookSecret: fakeWebhookSecret,
  };
}
