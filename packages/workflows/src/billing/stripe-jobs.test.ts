import { createBillingAccount, findCredits, recordStripeEvent } from '@swift-wing/database';
import { expect, test } from 'vitest';
import { openBillingWorker } from '../../tests/billing-worker.ts';

const { clock, createWorkspace, database, everything, fake, open } = await openBillingWorker();
const { run } = open(everything);
const minuteMs = 60_000;

async function buyPack(organizationId: string) {
  const workspaceId = await createWorkspace(organizationId, 0);
  const stripeCustomerId = `cus_${organizationId}`;
  fake.store.customers.set(stripeCustomerId, {
    id: stripeCustomerId,
    object: 'customer',
    created: 0,
    email: null,
    invoice_settings: { default_payment_method: null },
    metadata: {},
    name: 'Workspace',
  });
  await createBillingAccount(database, { workspaceId, stripeCustomerId });
  fake.addCard(stripeCustomerId);
  return { stripeCustomerId, workspaceId };
}

function payInvoice(customer: string) {
  const id = `in_${customer}`;
  const at = Math.floor(clock.at.getTime() / 1000);
  fake.store.invoices.set(id, {
    id,
    object: 'invoice',
    amount_due: 9,
    amount_paid: 9,
    billing_reason: 'manual',
    created: at,
    currency: 'usd',
    customer,
    default_payment_method: null,
    hosted_invoice_url: null,
    invoice_pdf: null,
    lines: {
      object: 'list',
      data: [
        {
          id: `il_${customer}`,
          object: 'line_item',
          amount: 9,
          period: { start: at, end: at },
          pricing: { type: 'price_details', price_details: { price: 'price_growth_credits' } },
          quantity: 1,
        },
      ],
      has_more: false,
    },
    parent: null,
    status: 'paid',
    status_transitions: { finalized_at: at, paid_at: at },
    total: 9,
  });
  return id;
}

async function readAllowance(workspaceId: string) {
  const month = `${clock.at.toISOString().slice(0, 7)}-01`;
  return (await findCredits(database, { workspaceId, month }))?.allowanceMicros;
}

test('credits a payment whose event was stored but not worked on', async () => {
  const { stripeCustomerId, workspaceId } = await buyPack('org_event');
  const objectId = payInvoice(stripeCustomerId);
  await recordStripeEvent(database, {
    id: 'evt_open',
    type: 'invoice.paid',
    objectId,
    customerId: stripeCustomerId,
  });

  await run('processStripeEvents');
  expect(await readAllowance(workspaceId)).toBe(0);

  clock.at = new Date(clock.at.getTime() + 2 * minuteMs);
  fake.fail(/customers/, 'down');
  await run('processStripeEvents');
  fake.recover();
  await run('processStripeEvents');
  expect(await readAllowance(workspaceId)).toBe(10_000_000);

  const { rows } = await database.execute(
    'select attempt_count, processed_at is null as is_open from stripe_events',
  );
  expect(rows).toEqual([{ attempt_count: 2, is_open: false }]);
  clock.at = new Date(clock.at.getTime() + 91 * 24 * 60 * minuteMs);
  await run('deleteOldStripeEvents');
  expect((await database.execute('select id from stripe_events')).rows).toEqual([]);
});

test('finds a payment whose event never came', async () => {
  const { stripeCustomerId, workspaceId } = await buyPack('org_lost');
  payInvoice(stripeCustomerId);

  await run('syncStaleBilling');

  expect(await readAllowance(workspaceId)).toBe(10_000_000);
});
