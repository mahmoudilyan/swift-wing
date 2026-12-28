import { randomUUID } from 'node:crypto';
import { billingSchema, workspaceSummarySchema } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { startBillingServer } from '../../tests/billing-server.ts';

const { ask, server } = await startBillingServer({ isBillingSetUp: false });
const admin = { organizationId: 'org_free' };

test('without Stripe the free credits work and nothing can be bought', async () => {
  const billing = billingSchema.parse((await ask(admin, 'GET', '/billing')).json());
  expect(billing).toMatchObject({
    setup: 'not_set_up',
    canBuyCredits: false,
    credits: { total: 1000, left: 1000, free: 1000, next: 1000 },
    plans: [],
    packs: [],
    status: 'none',
  });
  const summary = workspaceSummarySchema.parse((await ask(admin, 'GET', '/workspace')).json());
  expect(summary).toMatchObject({ canBuyCredits: false, buyingBlock: 'not_set_up' });

  const purchase = { credits: 1000, amount: 1, requestId: randomUUID(), useSavedMethod: false };
  const response = await ask(admin, 'POST', '/billing/credits', purchase);
  expect(response.statusCode).toBe(503);
  expect(response.json()).toMatchObject({ code: 'billing_not_set_up' });
});

test('the webhook does not exist', async () => {
  const response = await server.inject({ method: 'POST', url: '/webhooks/stripe', payload: {} });

  expect(response.statusCode).toBe(404);
});
