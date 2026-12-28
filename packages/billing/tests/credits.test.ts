import { randomUUID } from 'node:crypto';
import { findPayment } from '@swift-wing/database';
import { beforeEach, expect, test } from 'vitest';
import { buyCredits, describeBilling, findInvoiceFile, syncBilling } from '../src/index.ts';
import { openBilling } from './billing-fixture.ts';

const { clock, context, createWorkspace, deliver, fake, handle } = await openBilling({
  creditPriceWithoutPlan: 3000,
});

beforeEach(() => {
  clock.at = new Date('2026-12-01T00:00:00Z');
  fake.recover();
  fake.store.events.length = 0;
});

async function createCustomer(card = {}) {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  const { stripeCustomerId } = await workspace.readAccount();
  fake.addCard(stripeCustomerId, card);
  await deliver();
  return { ...workspace, stripeCustomerId };
}

function listInvoices(customerId: string, wanted: 'open' | 'void') {
  return [...fake.store.invoices.values()].filter(
    ({ customer, status }) => customer === customerId && status === wanted,
  );
}

test('the saved card pays at once, and the credits are there with the answer', async () => {
  const workspace = await createCustomer();

  expect(await workspace.buy(5000, 9000)).toEqual({ status: 'paid', credits: 5000 });

  expect(await workspace.readCredits()).toBe(15_000);
  const { credits, invoices } = await workspace.describe();
  expect(credits).toMatchObject({ total: 15_000, left: 15_000, boughtLeft: 5000 });
  const [invoice] = invoices;
  expect(invoice).toMatchObject({ kind: 'credits', credits: 5000, amountPaid: 9000 });
  const { workspaceId } = workspace;
  const file = await findInvoiceFile(context, { paymentId: invoice?.id ?? '', workspaceId });
  expect(file.url).toMatch(/^https:\/\/pay\.stripe\.com\//);
  const other = await createWorkspace();
  await expect(
    findInvoiceFile(context, { paymentId: invoice?.id ?? '', workspaceId: other.workspaceId }),
  ).rejects.toMatchObject({ code: 'no_invoice' });
});

test('pressing Pay twice makes one payment', async () => {
  const workspace = await createCustomer();
  const requestId = randomUUID();

  const answers = await Promise.all([
    workspace.buy(5000, 9000, requestId),
    workspace.buy(5000, 9000, requestId),
  ]);

  expect(answers).toEqual([
    { status: 'paid', credits: 5000 },
    { status: 'paid', credits: 5000 },
  ]);
  expect(await workspace.readCredits()).toBe(15_000);
});

test('a declined card charges nothing and leaves no open invoice', async () => {
  const workspace = await createCustomer({ behaviour: 'declined' });

  await expect(workspace.buy(1000, 1800)).rejects.toMatchObject({
    code: 'card_declined',
    statusCode: 402,
  });

  expect(await workspace.readCredits()).toBe(10_000);
  expect((await workspace.describe()).status).toBe('active');
  expect(listInvoices(workspace.stripeCustomerId, 'open')).toEqual([]);
});

test('a card that needs confirming goes to Stripe and is credited after it', async () => {
  const workspace = await createCustomer({ behaviour: 'requires_action' });

  const answer = await workspace.buy(1000, 1800);
  expect(answer.status).toBe('redirect');
  expect(JSON.stringify(answer)).toContain('https://invoice.stripe.com/');
  await deliver();
  expect(await workspace.readCredits()).toBe(10_000);

  fake.confirmInvoice(('url' in answer ? answer.url : '').split('/').at(-1) ?? '');
  await deliver();
  expect(await workspace.readCredits()).toBe(11_000);
});

test('an invoice nobody confirmed is voided after a day', async () => {
  const workspace = await createCustomer({ behaviour: 'requires_action' });
  await workspace.buy(1000, 1800);
  await syncBilling(context, workspace.stripeCustomerId);
  expect((await workspace.readAccount()).openInvoiceId).not.toBeNull();

  clock.at = new Date('2026-12-02T00:00:01Z');
  await syncBilling(context, workspace.stripeCustomerId);

  expect((await workspace.readAccount()).openInvoiceId).toBeNull();
});

test('a workspace without a plan pays more, through Checkout, which keeps the card', async () => {
  const workspace = await createWorkspace();
  expect((await workspace.describe()).packs[0]).toEqual({ credits: 1000, price: 3000 });

  const answer = await workspace.buy(5000, 15_000);
  const sessionId = ('url' in answer ? answer.url : '').split('/').at(-1) ?? '';
  expect((await workspace.describe(sessionId)).checkout).toBeNull();
  fake.completeCheckout(sessionId);

  const { checkout, credits, paymentMethod } = await workspace.describe(sessionId);
  expect(checkout).toEqual({ state: 'paid', planName: null, credits: 5000 });
  expect(credits).toMatchObject({ total: 6000, boughtLeft: 5000 });
  expect(paymentMethod).toMatchObject({ lastFour: '4417' });
  await deliver();
  expect(await workspace.readCredits()).toBe(6000);

  const other = await createWorkspace();
  await other.buy(1000, 3000);
  expect((await other.describe(sessionId)).checkout).toBeNull();
});

test('a payment that clears later is on its way until it is paid', async () => {
  const workspace = await createWorkspace();
  const answer = await workspace.buy(1000, 3000);
  const sessionId = ('url' in answer ? answer.url : '').split('/').at(-1) ?? '';
  fake.completeCheckout(sessionId, { isSlow: true });
  expect((await workspace.describe(sessionId)).checkout).toMatchObject({ state: 'processing' });

  fake.settleCheckout(sessionId);
  await deliver();
  expect((await workspace.describe(sessionId)).checkout).toMatchObject({ state: 'paid' });
  expect(await workspace.readCredits()).toBe(2000);
});

test('refuses an old price, a workspace without a limit, and tax without Checkout', async () => {
  const workspace = await createCustomer();
  await expect(workspace.buy(1000, 1799)).rejects.toMatchObject({ code: 'price_changed' });
  const unlimited = await createWorkspace(null);
  await expect(unlimited.buy(1000, 3000)).rejects.toMatchObject({ code: 'cannot_buy' });

  const purchase = { credits: 1000, amount: 1800, useSavedMethod: true } as const;
  expect(
    await buyCredits({ ...context, isTaxOn: true }, workspace.buyer, {
      ...purchase,
      requestId: randomUUID(),
    }),
  ).toMatchObject({ status: 'redirect' });
});

test('says that nothing was charged only when that is certain', async () => {
  const workspace = await createCustomer();
  fake.fail(/POST \/v1\/invoices$/, 'down');
  await expect(workspace.buy(1000, 1800)).rejects.toMatchObject({ code: 'billing_unreachable' });

  fake.recover();
  fake.fail(/\/pay$/, 'answer_lost');
  await expect(workspace.buy(1000, 1800)).rejects.toMatchObject({ code: 'payment_uncertain' });

  expect(await workspace.readCredits()).toBe(11_000);
});

test('20 parallel copies of an event, in any order, credit a payment once', async () => {
  const workspace = await createCustomer();
  await workspace.buy(5000, 9000);
  const events = fake.store.events.splice(0);
  await context.database.execute('delete from payments');

  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      handle(index % 2 === 0 ? events : events.toReversed()),
    ),
  );

  expect(await workspace.readCredits()).toBe(15_000);
  expect((await workspace.describe()).invoices).toHaveLength(2);
});

test('a refund of half a pack takes half of its credits back, once', async () => {
  const workspace = await createCustomer();
  await workspace.buy(5000, 9000);
  const { workspaceId } = workspace;
  const [invoice] = (await workspace.describe()).invoices;
  const payment = await findPayment(context.database, { id: invoice?.id ?? '', workspaceId });
  fake.refund(payment?.stripeInvoiceId ?? '', 4500);
  const events = fake.store.events.splice(0);

  await handle([...events, ...events]);
  await Promise.all([handle(events), handle(events)]);

  expect(await workspace.readCredits()).toBe(12_500);
  expect((await workspace.describe()).invoices[0]).toMatchObject({ refunded: 'partly' });

  fake.loseDispute(payment?.stripeInvoiceId ?? '');
  await deliver();
  expect(await workspace.readCredits()).toBe(10_000);
  expect((await workspace.describe()).invoices[0]).toMatchObject({ refunded: 'fully' });
});

test('credits and invoices are still shown when Stripe cannot be reached', async () => {
  const workspace = await createCustomer();
  const down = {
    ...context,
    catalog: {
      load: () => Promise.reject(new Error('down')),
      peek: () => Promise.resolve(undefined),
    },
  };
  const { workspaceId } = workspace;

  expect(await describeBilling(down, { workspaceId, isAdmin: true })).toMatchObject({
    setup: 'unreachable',
    canBuyCredits: false,
    plans: [],
    packs: [],
    credits: { total: 10_000 },
    invoices: [{ planName: 'Growth' }],
  });
  expect(await describeBilling(context, { workspaceId, isAdmin: false })).toMatchObject({
    canBuyCredits: false,
    invoices: [],
    packs: [],
    paymentMethod: null,
    current: { name: 'Growth' },
  });
});

test('a second click a moment later still leads to Checkout', async () => {
  const workspace = await createWorkspace();
  const requestId = randomUUID();
  await workspace.buy(1000, 3000, requestId);

  clock.at = new Date('2026-12-01T00:00:01Z');

  expect(await workspace.buy(1000, 3000, requestId)).toMatchObject({ status: 'redirect' });
});

test.each([/\/pay$/, /POST \/v1\/invoices$/])(
  'a click while the same payment runs neither voids it nor says it was not charged (%s)',
  async (step) => {
    const workspace = await createCustomer();
    fake.fail(step, 'key_in_use');

    await expect(workspace.buy(1000, 1800)).rejects.toMatchObject({ code: 'payment_uncertain' });

    expect(listInvoices(workspace.stripeCustomerId, 'void')).toEqual([]);
  },
);

test('a saved method that clears later is on its way, and is never voided', async () => {
  const workspace = await createCustomer({ behaviour: 'slow' });

  expect(await workspace.buy(1000, 1800)).toEqual({ status: 'processing' });
  expect(await workspace.readCredits()).toBe(10_000);

  clock.at = new Date('2026-12-05T00:00:00Z');
  await syncBilling(context, workspace.stripeCustomerId);
  const [invoice] = listInvoices(workspace.stripeCustomerId, 'open');
  fake.confirmInvoice(invoice?.id ?? '');
  await deliver();
  expect(await workspace.readCredits()).toBe(11_000);
});

test('an invoice the operator wrote by hand stays open', async () => {
  const workspace = await createCustomer();
  const invoice = await context.stripe.invoices.create({ customer: workspace.stripeCustomerId });
  await context.stripe.invoices.finalizeInvoice(invoice.id);

  clock.at = new Date('2026-12-05T00:00:00Z');
  await syncBilling(context, workspace.stripeCustomerId);

  expect(listInvoices(workspace.stripeCustomerId, 'open')).toMatchObject([{ id: invoice.id }]);
});

test('an operator hears of a refund that no invoice explains', async () => {
  const workspace = await createCustomer();
  await workspace.buy(1000, 1800);
  await deliver();
  const [charge] = [...fake.store.charges.values()].slice(-1);
  fake.store.invoicePayments.clear();

  await handle([
    {
      id: 'evt_refund',
      object: 'event',
      api_version: '2026-12-16.endive',
      created: 0,
      data: { object: { ...charge, id: charge?.id ?? '', object: 'charge' } },
      livemode: false,
      type: 'charge.refunded',
    },
  ]);

  expect(context.log).toHaveBeenCalledWith(
    'error',
    expect.stringContaining('refund'),
    expect.objectContaining({ charge: charge?.id }),
  );
});
