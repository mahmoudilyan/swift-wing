import { listPayments } from '@swift-wing/database';
import { beforeEach, expect, test } from 'vitest';
import {
  changePlan,
  keepPlan,
  openInvoice,
  openPortal,
  previewPlan,
  syncBilling,
} from '../src/index.ts';
import { openBilling } from './billing-fixture.ts';

const billing = await openBilling();
const { clock, context, createWorkspace, deliver, fake } = billing;

beforeEach(() => {
  clock.at = new Date('2026-12-01T00:00:00Z');
  fake.recover();
  fake.store.events.length = 0;
});

function moveTo(date: string) {
  clock.at = new Date(date);
  fake.renewAll();
}

test('a first plan goes through Checkout and gives its credits once it is paid', async () => {
  const workspace = await createWorkspace();
  const checkoutId = await workspace.startPlan('growth');

  expect(await workspace.readCredits()).toBe(10_000);
  expect(context.onCreditsAdded).toHaveBeenCalledWith(workspace.workspaceId);
  const described = await workspace.describe(checkoutId);
  expect(described).toMatchObject({
    setup: 'ready',
    canBuyCredits: true,
    status: 'active',
    current: { key: 'growth', name: 'Growth', endsOn: null, nextPlanName: null },
    credits: { total: 10_000, left: 10_000, used: 0, free: 1000, next: 10_000 },
    paymentMethod: { type: 'card', brand: 'visa', lastFour: '4417' },
    packs: [
      { credits: 1000, price: 1800 },
      { credits: 5000, price: 9000 },
      { credits: 10_000, price: 18_000 },
    ],
    checkout: { state: 'paid', planName: 'Growth', credits: null },
  });
  expect(described.plans.map(({ key, state }) => [key, state])).toEqual([
    ['starter', 'available'],
    ['growth', 'current'],
    ['scale', 'available'],
  ]);
  expect(described.invoices).toMatchObject([
    { kind: 'plan', planName: 'Growth', month: '2026-12-01', amountPaid: 14_900 },
  ]);
});

test('a plan bought during the month costs and gives the rest of it', async () => {
  clock.at = new Date('2026-12-20T00:00:00Z');
  const workspace = await createWorkspace();
  const request = { planKey: 'growth', workspaceId: workspace.workspaceId };

  expect(await previewPlan(context, request)).toEqual({
    kind: 'start',
    amountDue: 5768,
    creditsAdded: 3870,
    prorationDate: null,
    monthlyPrice: 14_900,
    monthlyCredits: 10_000,
    startsOn: '2027-01-01',
  });
  await workspace.startPlan('growth');

  expect(await workspace.readCredits()).toBe(1000 + 3870);
  expect((await workspace.describe()).invoices).toMatchObject([
    { kind: 'plan_start', planName: 'Growth', amountPaid: 5768, credits: 3870 },
  ]);
});

test('Growth to Scale on 20 December charges $96.77 and adds 11,612 credits', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  clock.at = new Date('2026-12-20T00:00:00Z');
  const request = { planKey: 'scale', workspaceId: workspace.workspaceId };

  expect(await previewPlan(context, request)).toMatchObject({
    kind: 'bigger',
    amountDue: 9677,
    creditsAdded: 11_612,
  });
  expect(await workspace.change('scale')).toEqual({ status: 'changed' });

  expect(await workspace.readCredits()).toBe(21_612);
  const { credits, current, invoices } = await workspace.describe();
  expect(current).toMatchObject({ key: 'scale', nextPlanName: null });
  expect(credits.next).toBe(40_000);
  expect(invoices[0]).toMatchObject({
    kind: 'plan_change',
    planName: 'Scale',
    previousPlanName: 'Growth',
    amountPaid: 9677,
    credits: 11_612,
  });
});

test('Growth to Starter charges nothing, keeps the month, and bills $49 in January', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  clock.at = new Date('2026-12-20T00:00:00Z');

  expect(await workspace.change('starter')).toEqual({ status: 'changed' });

  const december = await workspace.describe();
  expect(december.current).toEqual({
    key: 'growth',
    name: 'Growth',
    endsOn: null,
    nextPlanName: 'Starter',
  });
  expect(december.credits).toMatchObject({ total: 10_000, next: 2500 });
  expect(december.plans.map(({ state }) => state)).toEqual(['next', 'current', 'available']);
  expect(december.invoices).toHaveLength(1);

  moveTo('2027-01-01T00:00:00Z');
  expect((await workspace.describe()).status).toBe('renewing');
  await deliver();

  const january = await workspace.describe();
  expect(january.status).toBe('active');
  expect(january.invoices[0]).toMatchObject({ planName: 'Starter', amountPaid: 4900 });
  expect(await workspace.readCredits()).toBe(2500);
});

test('Starter for January and then Scale costs the same as going to Scale directly', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  clock.at = new Date('2026-12-20T00:00:00Z');
  await workspace.change('starter');

  expect(
    await previewPlan(context, { planKey: 'scale', workspaceId: workspace.workspaceId }),
  ).toMatchObject({ amountDue: 9677, creditsAdded: 11_612 });
  await workspace.change('scale');

  expect(await workspace.readCredits()).toBe(21_612);
  expect((await workspace.describe()).current).toMatchObject({ key: 'scale', nextPlanName: null });
});

test('a declined upgrade leaves the plan, the credits and the invoices as they were', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  clock.at = new Date('2026-12-20T00:00:00Z');
  const { stripeCustomerId, stripeSubscriptionId } = await workspace.readAccount();
  fake.addCard(stripeCustomerId, { behaviour: 'declined' });
  await deliver();

  await expect(workspace.change('scale')).rejects.toMatchObject({ code: 'card_declined' });
  await deliver();

  expect(fake.store.subscriptions.get(stripeSubscriptionId ?? '')).toMatchObject({
    pending_update: null,
    status: 'active',
    items: { data: [{ price: { id: 'price_growth' } }] },
  });
  expect(await workspace.describe()).toMatchObject({
    status: 'active',
    current: { key: 'growth', nextPlanName: null },
    credits: { total: 10_000 },
    invoices: [{ planName: 'Growth' }],
  });
  await expect(openInvoice(context, workspace.workspaceId)).rejects.toMatchObject({
    code: 'nothing_open',
  });
});

test('an upgrade that the bank asks about is finished on the page of Stripe', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  clock.at = new Date('2026-12-20T00:00:00Z');
  const { stripeCustomerId } = await workspace.readAccount();
  fake.cancelInPortal((await workspace.readAccount()).stripeSubscriptionId ?? '');
  fake.addCard(stripeCustomerId, { behaviour: 'requires_action' });
  await deliver();

  const answer = await workspace.change('scale');
  await deliver();
  expect(await workspace.describe()).toMatchObject({
    status: 'needs_confirming',
    credits: { total: 10_000 },
    current: { endsOn: '2026-12-31' },
  });
  const { url } = await openInvoice(context, workspace.workspaceId);
  expect(answer).toEqual({ status: 'redirect', url });

  fake.confirmInvoice(url.split('/').at(-1) ?? '');
  await deliver();
  expect(await workspace.describe()).toMatchObject({
    status: 'active',
    credits: { total: 21_612, next: 40_000 },
    current: { key: 'scale', endsOn: null },
  });
});

test('an upgrade is refused when its price or its month changed', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  clock.at = new Date('2026-12-20T00:00:00Z');
  const prorationDate = clock.at.getTime() / 1000;
  const change = (amountDue: number, date: number | null = prorationDate) =>
    changePlan(context, workspace.buyer, { planKey: 'scale', amountDue, prorationDate: date });

  await expect(change(9676)).rejects.toMatchObject({ code: 'price_changed', statusCode: 409 });
  await expect(change(9677, null)).rejects.toMatchObject({ code: 'price_changed' });
  clock.at = new Date('2026-12-20T00:16:00Z');
  await expect(change(9677)).rejects.toMatchObject({ code: 'price_changed' });
  expect(await workspace.readCredits()).toBe(10_000);
});

test('a cancelled plan runs until the end of the month and can be kept', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  const { workspaceId } = workspace;
  const { url } = await openPortal(context, { purpose: 'cancel', workspaceId });
  expect(url).toMatch(/^https:\/\/billing\.stripe\.com\//);
  const cancel = async () => {
    fake.cancelInPortal((await workspace.readAccount()).stripeSubscriptionId ?? '');
    await deliver();
  };
  await cancel();
  expect(await workspace.describe()).toMatchObject({
    current: { key: 'growth', endsOn: '2026-12-31' },
    credits: { total: 10_000, next: 1000 },
  });
  await expect(openPortal(context, { purpose: 'cancel', workspaceId })).rejects.toMatchObject({
    code: 'nothing_to_cancel',
  });

  expect(await keepPlan(context, workspaceId)).toEqual({ status: 'changed' });
  expect((await workspace.describe()).current).toMatchObject({ endsOn: null });

  await cancel();
  moveTo('2027-01-01T00:00:00Z');
  await deliver();
  expect(await workspace.describe()).toMatchObject({
    status: 'none',
    current: null,
    credits: { total: 1000, next: 1000 },
  });
});

test('a new card pays the next month, and a failed payment keeps the credits back', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  const { stripeCustomerId } = await workspace.readAccount();
  fake.addCard(stripeCustomerId, { behaviour: 'declined', brand: 'mastercard', lastFour: '0002' });
  await deliver();
  expect((await workspace.describe()).paymentMethod).toEqual({
    type: 'card',
    brand: 'mastercard',
    lastFour: '0002',
  });

  moveTo('2027-01-01T00:00:00Z');
  await deliver();
  expect(await workspace.describe()).toMatchObject({
    status: 'payment_due',
    credits: { total: 1000, next: 10_000 },
  });
  await expect(workspace.change('scale')).rejects.toMatchObject({ code: 'payment_due' });

  const { url } = await openInvoice(context, workspace.workspaceId);
  fake.confirmInvoice(url.split('/').at(-1) ?? '');
  await deliver();
  expect(await workspace.describe()).toMatchObject({
    status: 'active',
    credits: { total: 10_000 },
  });
});

test('two tabs cannot buy two first plans', async () => {
  const workspace = await createWorkspace();
  const first = await workspace.change('starter');
  const second = await workspace.change('growth');
  const idOf = (answer: typeof first) =>
    ('url' in answer ? answer.url.split('/').at(-1) : '') ?? '';

  expect(() => fake.completeCheckout(idOf(first))).toThrow('expired');
  fake.completeCheckout(idOf(second));
  await expect(workspace.change('scale')).rejects.toMatchObject({ code: 'price_changed' });
});

test('refuses plans that do not exist, are covered, or are there already', async () => {
  const workspace = await createWorkspace(25_000_000);
  await expect(workspace.change('nothing')).rejects.toMatchObject({ code: 'no_plan' });
  await expect(workspace.change('starter')).rejects.toMatchObject({ code: 'plan_covered' });
  expect((await workspace.describe()).plans.map(({ state }) => state)).toEqual([
    'covered',
    'available',
    'available',
  ]);
  await workspace.startPlan('growth');
  await expect(workspace.change('growth')).rejects.toMatchObject({ code: 'plan_unchanged' });

  const unlimited = await createWorkspace(null);
  await expect(unlimited.change('growth')).rejects.toMatchObject({ code: 'cannot_buy' });
  expect(await unlimited.describe()).toMatchObject({
    canBuyCredits: false,
    plans: [],
    packs: [],
    credits: { total: null, left: null, next: null },
  });
});

test('reports a plan price it does not know, and keeps the event open', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  const { stripeCustomerId } = await workspace.readAccount();
  const plans = { ...fake.planSettings, plans: fake.planSettings.plans.slice(0, 1) };

  await context.database.execute('delete from payments');
  await expect(syncBilling({ ...context, plans }, stripeCustomerId)).rejects.toThrow(
    'not in STRIPE_PLANS: price_growth',
  );
  await syncBilling(context, stripeCustomerId);
  expect(
    await listPayments(context.database, { workspaceId: workspace.workspaceId, limit: 5 }),
  ).toHaveLength(1);
});

test('a bigger plan whose payment clears later is on its way, not declined', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  clock.at = new Date('2026-12-20T00:00:00Z');
  const { stripeCustomerId } = await workspace.readAccount();
  fake.addCard(stripeCustomerId, { behaviour: 'slow' });
  await deliver();

  expect(await workspace.change('scale')).toEqual({ status: 'processing' });
  expect(await workspace.readCredits()).toBe(10_000);

  const { url } = await openInvoice(context, workspace.workspaceId);
  fake.confirmInvoice(url.split('/').at(-1) ?? '');
  await deliver();
  expect(await workspace.readCredits()).toBe(21_612);
});

test('never starts a second plan next to one with a price it does not know', async () => {
  const workspace = await createWorkspace();
  await workspace.startPlan('growth');
  const { stripeSubscriptionId } = await workspace.readAccount();
  await context.database.execute('delete from payments');
  clock.at = new Date('2027-02-20T00:00:00Z');
  const price = fake.store.prices.get('price_growth');
  const subscription = fake.store.subscriptions.get(stripeSubscriptionId ?? '');
  if (price === undefined || subscription === undefined) {
    throw new Error('The plan is missing');
  }
  subscription.items.data[0].price = { ...price, id: 'price_by_hand' };
  await syncBilling(context, subscription.customer);

  await expect(workspace.change('growth')).rejects.toMatchObject({ statusCode: 409 });
});
