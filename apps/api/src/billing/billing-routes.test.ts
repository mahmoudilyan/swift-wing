import { randomUUID } from 'node:crypto';
import { signEvent } from '@swift-wing/billing/testing';
import type { FakeEvent } from '@swift-wing/billing/testing';
import { billingSchema, planChangeAnswerSchema, workspaceSummarySchema } from '@swift-wing/shared';
import { beforeEach, expect, test, vi } from 'vitest';
import { startBillingServer } from '../../tests/billing-server.ts';

const { ask, clock, database, fake, logLines, server } = await startBillingServer();

beforeEach(() => {
  fake.recover();
  clock.at = new Date('2026-12-01T00:00:00Z');
  fake.store.events.length = 0;
});

function post(body: string, signature?: string) {
  return server.inject({
    method: 'POST',
    url: '/webhooks/stripe',
    headers: {
      'content-type': 'application/json',
      ...(signature === undefined ? {} : { 'stripe-signature': signature }),
    },
    payload: body,
  });
}

function send(event: FakeEvent) {
  const { body, signature } = signEvent(event);
  return post(body, signature);
}

async function readBilling(organizationId: string, query = '') {
  return billingSchema.parse((await ask({ organizationId }, 'GET', `/billing${query}`)).json());
}

async function startGrowth(organizationId: string) {
  const answer = await ask({ organizationId }, 'POST', '/billing/plan', {
    planKey: 'growth',
    prorationDate: null,
    amountDue: 14_900,
  });
  const parsed = planChangeAnswerSchema.parse(answer.json());
  const id = ('url' in parsed ? parsed.url : '').split('/').at(-1) ?? '';
  fake.completeCheckout(id);
  return id;
}

test('a plan bought in Checkout is credited by the webhook, with the browser closed', async () => {
  const organizationId = 'org_webhook';
  await startGrowth(organizationId);
  const events = fake.store.events.splice(0);

  const answers = await Promise.all(
    events.flatMap((event) => Array.from({ length: 20 }, () => send(event))),
  );
  expect(new Set(answers.map(({ statusCode }) => statusCode))).toEqual(new Set([200]));

  await vi.waitFor(async () => {
    expect((await readBilling(organizationId)).credits.total).toBe(10_000);
  });
  const { credits, plan, canBuyCredits, buyingBlock } = workspaceSummarySchema.parse(
    (await ask({ organizationId }, 'GET', '/workspace')).json(),
  );
  expect({ plan, canBuyCredits, buyingBlock }).toEqual({
    plan: { name: 'Growth' },
    canBuyCredits: true,
    buyingBlock: null,
  });
  expect(credits).toMatchObject({ monthly: 10_000, next: 10_000, renewsOn: '2027-01-01' });
});

test('a wrong signature answers 400 and stores nothing', async () => {
  const [event] = fake.store.events;
  expect(event).toBeUndefined();
  const body = JSON.stringify({ id: 'evt_forged', type: 'invoice.paid' });
  for (const signature of [
    undefined,
    '',
    't=1,v1=aa',
    signEvent({ ...forged }, 'whsec_no').signature,
  ]) {
    const response = await post(body, signature);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'Invalid signature' });
  }
  const { rows } = await database.execute(`select id from stripe_events where id = 'evt_forged'`);
  expect(rows).toEqual([]);
});

const forged: FakeEvent = {
  id: 'evt_forged',
  object: 'event',
  api_version: '2026-12-16.endive',
  created: 0,
  data: { object: { id: 'in_1', object: 'invoice', customer: 'cus_1' } },
  livemode: false,
  type: 'invoice.paid',
};

test('the event stays open when the work after the answer fails', async () => {
  await startGrowth('org_failing');
  const event = fake.store.events.find(({ type }) => type === 'invoice.paid');
  fake.fail(/customers/, 'down');

  expect((await send(event ?? forged)).statusCode).toBe(200);
  await vi.waitFor(
    () => {
      expect(logLines.join('')).toContain('A Stripe event failed');
    },
    { timeout: 10_000 },
  );
  const { rows } = await database.execute(
    `select type from stripe_events where processed_at is null and id = '${event?.id ?? ''}'`,
  );
  expect(rows).toEqual([{ type: 'invoice.paid' }]);
});

test('buys credits with the saved card, and shows them on the way back from Checkout', async () => {
  const organizationId = 'org_buyer';
  const checkout = await startGrowth(organizationId);
  expect((await readBilling(organizationId, `?checkout=${checkout}`)).checkout).toEqual({
    state: 'paid',
    planName: 'Growth',
    credits: null,
  });

  const purchase = { credits: 5000, amount: 9000, requestId: randomUUID(), useSavedMethod: true };
  const paid = await ask({ organizationId }, 'POST', '/billing/credits', purchase);
  expect(paid.json()).toEqual({ status: 'paid', credits: 5000 });
  const { invoices } = await readBilling(organizationId, '?invoices=all');
  const file = await ask(
    { organizationId },
    'GET',
    `/billing/invoices/${invoices[0]?.id ?? ''}/file`,
  );
  expect(file.json()).toHaveProperty('url');

  const wrong = await ask({ organizationId }, 'POST', '/billing/credits', {
    ...purchase,
    requestId: randomUUID(),
    amount: 1,
  });
  expect(wrong.statusCode).toBe(409);
  expect(wrong.json()).toEqual({
    error: 'The price changed. Check it and pay again.',
    code: 'price_changed',
  });
  const odd = await ask({ organizationId }, 'POST', '/billing/credits', {
    ...purchase,
    credits: 7,
  });
  expect(odd.statusCode).toBe(400);
});

test('a member sees the credits, and may not do anything that costs money', async () => {
  const organizationId = 'org_member';
  await startGrowth(organizationId);
  await readBilling(organizationId);
  const member = { organizationId, role: 'member', userId: 'user_member' } as const;
  const billing = billingSchema.parse((await ask(member, 'GET', '/billing')).json());
  expect(billing).toMatchObject({ isAdmin: false, canBuyCredits: false, invoices: [] });
  const summary = (await ask(member, 'GET', '/workspace')).json<object>();
  expect(summary).toMatchObject({ canBuyCredits: false, buyingBlock: 'not_admin' });

  const requests = [
    ['GET', '/billing/plans/scale/preview'],
    ['POST', '/billing/plan'],
    ['POST', '/billing/plan/keep'],
    ['POST', '/billing/credits'],
    ['POST', '/billing/portal'],
    ['POST', '/billing/open-invoice'],
    ['GET', `/billing/invoices/${randomUUID()}/file`],
    ['GET', '/workspace/deletion-preview'],
    ['POST', '/workspace/delete'],
    ['POST', '/workspace/restore'],
  ] as const;
  for (const [method, url] of requests) {
    const response = await ask(member, method, url);
    expect([url, response.statusCode]).toEqual([url, 403]);
    expect(response.json()).toEqual({
      error: 'Only an admin of this workspace can do this.',
      code: 'admin_only',
    });
  }
});

test('says when Stripe cannot be reached, and never logs a secret', async () => {
  const organizationId = 'org_offline';
  await startGrowth(organizationId);
  await readBilling(organizationId);
  fake.fail(/portal/, 'down');

  const response = await ask({ organizationId }, 'POST', '/billing/portal', { purpose: 'card' });

  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({
    error: 'We could not reach our payment provider. You were not charged.',
    code: 'billing_unreachable',
  });
  expect(logLines.join('')).not.toMatch(/sk_test_fake|whsec_fake/);
});
