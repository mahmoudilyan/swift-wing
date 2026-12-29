import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  claimOpenStripeEvents,
  createBillingAccount,
  deleteFinishedStripeEvents,
  ensureWorkspace,
  findBillingAccount,
  findCredits,
  findMonthPlan,
  findPayment,
  findWorkspaceByCustomer,
  finishStripeEvent,
  listAccountsToSync,
  listPayments,
  postponeSync,
  recordStripeEvent,
  reserveSearchCredits,
  reversePayment,
  savePayments,
  settleSearchCredits,
} from '../src/index.ts';
import type { AccountState, NewPayment } from '../src/index.ts';
import { billingAccounts, creditMonths, stripeEvents } from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const noon = new Date('2026-12-15T12:00:00Z');
const later = new Date('2026-12-15T13:00:00Z');

const account: AccountState = {
  stripeSubscriptionId: null,
  subscriptionStatus: null,
  planKey: null,
  currentPeriodEnd: null,
  cancelsAt: null,
  paymentMethodId: null,
  paymentMethodType: null,
  cardBrand: null,
  cardLastFour: null,
  openInvoiceId: null,
};

async function createAccount() {
  const workspaceId = await ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: 1_000_000,
  });
  const stripeCustomerId = `cus_${randomUUID()}`;
  await createBillingAccount(database, { workspaceId, stripeCustomerId });
  return { workspaceId, stripeCustomerId };
}

function planPayment(stripeInvoiceId: string, change: Partial<NewPayment> = {}): NewPayment {
  return {
    stripeInvoiceId,
    kind: 'plan',
    month: '2026-12-01',
    planKey: 'growth',
    planName: 'Growth',
    creditMicros: 10_000_000,
    amountPaid: 14_900,
    currency: 'usd',
    paidAt: noon,
    ...change,
  };
}

test('keeps the first customer when two requests create one', async () => {
  const { workspaceId, stripeCustomerId } = await createAccount();

  await createBillingAccount(database, { workspaceId, stripeCustomerId: `cus_${randomUUID()}` });

  expect(await findBillingAccount(database, workspaceId)).toMatchObject({ stripeCustomerId });
  expect(await findWorkspaceByCustomer(database, stripeCustomerId)).toEqual({
    id: workspaceId,
    name: 'Workspace',
  });
  expect(await findWorkspaceByCustomer(database, 'cus_unknown')).toBeUndefined();
});

test('saves each invoice once, and lets every payment see the ones before it', async () => {
  const { workspaceId } = await createAccount();
  const first = `in_${randomUUID()}`;
  const second = `in_${randomUUID()}`;
  const seen: string[][] = [];
  const save = () =>
    savePayments(database, {
      workspaceId,
      readAt: noon,
      account,
      invoiceIds: [first, second],
      readPayment: (invoiceId, saved) => {
        seen.push(saved.map(({ stripeInvoiceId }) => stripeInvoiceId));
        return planPayment(invoiceId, { paidAt: invoiceId === first ? noon : later });
      },
    });

  const results = await Promise.all(Array.from({ length: 10 }, save));

  expect(results.flatMap(({ inserted }) => inserted)).toHaveLength(2);
  expect(seen).toEqual([[], [first]]);
  const saved = await listPayments(database, { workspaceId, limit: 12 });
  expect(saved.map(({ stripeInvoiceId }) => stripeInvoiceId)).toEqual([second, first]);
});

test('an older look at Stripe never replaces a newer one', async () => {
  const { workspaceId } = await createAccount();
  const save = (readAt: Date, planKey: string) =>
    savePayments(database, {
      workspaceId,
      readAt,
      account: {
        ...account,
        planKey,
        stripeSubscriptionId: workspaceId,
        subscriptionStatus: 'active',
      },
      invoiceIds: [],
      readPayment: () => undefined,
    });

  expect((await save(later, 'scale')).hasPlanChanged).toBe(true);
  expect((await save(noon, 'growth')).hasPlanChanged).toBe(false);

  expect(await findBillingAccount(database, workspaceId)).toMatchObject({
    planKey: 'scale',
    syncedAt: later,
  });
});

test('the plan of a month is that of its newest plan payment', async () => {
  const { workspaceId } = await createAccount();
  const invoices = new Map(
    [
      planPayment('a'),
      planPayment('b', { kind: 'plan_change', planKey: 'scale', planName: 'Scale', paidAt: later }),
      planPayment('c', {
        kind: 'credits',
        month: null,
        planKey: null,
        planName: null,
        paidAt: new Date('2026-12-16T00:00:00Z'),
      }),
    ].map((payment) => {
      const stripeInvoiceId = `in_${randomUUID()}`;
      return [stripeInvoiceId, { ...payment, stripeInvoiceId }];
    }),
  );
  await savePayments(database, {
    workspaceId,
    readAt: noon,
    account,
    invoiceIds: [...invoices.keys()],
    readPayment: (id) => invoices.get(id),
  });

  expect(await findMonthPlan(database, { workspaceId, month: '2026-12-01' })).toEqual({
    key: 'scale',
    name: 'Scale',
  });
  expect(await findMonthPlan(database, { workspaceId, month: '2027-01-01' })).toBeUndefined();
});

test('takes back the refunded share of the credits, once, and never gives it again', async () => {
  const { workspaceId } = await createAccount();
  const stripeInvoiceId = `in_${randomUUID()}`;
  await savePayments(database, {
    workspaceId,
    readAt: noon,
    account,
    invoiceIds: [stripeInvoiceId],
    readPayment: () => planPayment(stripeInvoiceId, { creditMicros: 5_000_000, amountPaid: 9000 }),
  });
  const refund = (amountRefunded: number) =>
    reversePayment(database, { stripeInvoiceId, amountRefunded });
  const read = () => findPayment(database, { workspaceId, stripeInvoiceId });

  await Promise.all(Array.from({ length: 5 }, () => refund(4500)));
  expect(await read()).toMatchObject({ reversedMicros: 2_500_000, amountRefunded: 4500 });
  await refund(1000);
  expect(await read()).toMatchObject({ reversedMicros: 2_500_000, amountRefunded: 4500 });
  await refund(20_000);
  expect(await read()).toMatchObject({ reversedMicros: 5_000_000, amountRefunded: 9000 });
  expect(await reversePayment(database, { stripeInvoiceId: 'in_no', amountRefunded: 1 })).toBe(
    false,
  );
  const other = await createAccount();
  expect(
    await findPayment(database, { workspaceId: other.workspaceId, stripeInvoiceId }),
  ).toBeUndefined();
});

test('looks again at accounts that are stale, or whose month is not paid', async () => {
  await database.delete(billingAccounts);
  const accounts = await Promise.all(Array.from({ length: 4 }, createAccount));
  const [fresh, stale, unpaid, paid] = accounts;
  if (!fresh || !stale || !unpaid || !paid) {
    throw new Error('The accounts are missing');
  }
  const update = (
    { workspaceId }: { workspaceId: string },
    change: Partial<typeof billingAccounts.$inferInsert>,
  ) =>
    database
      .update(billingAccounts)
      .set(change)
      .where(eq(billingAccounts.workspaceId, workspaceId));
  const live = { subscriptionStatus: 'active', syncedAt: new Date('2026-12-15T10:00:00Z') };
  await update(fresh, { syncedAt: new Date('2026-12-15T10:00:00Z') });
  await update(stale, { syncedAt: new Date('2026-12-13T10:00:00Z') });
  await update(unpaid, { ...live, stripeSubscriptionId: 'sub_1' });
  const stripeInvoiceId = `in_${randomUUID()}`;
  await savePayments(database, {
    workspaceId: paid.workspaceId,
    readAt: noon,
    account,
    invoiceIds: [stripeInvoiceId],
    readPayment: (invoiceId) => planPayment(invoiceId),
  });
  await update(paid, { ...live, stripeSubscriptionId: 'sub_2' });
  const list = () =>
    listAccountsToSync(database, {
      month: '2026-12-01',
      syncedBefore: new Date('2026-12-14T12:00:00Z'),
      unpaidSyncedBefore: new Date('2026-12-15T11:00:00Z'),
      limit: 10,
    });

  expect(await list()).toEqual([stale.stripeCustomerId, unpaid.stripeCustomerId]);
  await postponeSync(database, { stripeCustomerId: stale.stripeCustomerId, at: noon });
  expect(await list()).toEqual([unpaid.stripeCustomerId]);
});

test('keeps an event open until it is done, and gives up after 100 attempts', async () => {
  const event = { id: 'evt_1', type: 'invoice.paid', objectId: 'in_1', customerId: 'cus_1' };
  expect(
    (
      await Promise.all(Array.from({ length: 20 }, () => recordStripeEvent(database, event)))
    ).filter(Boolean),
  ).toHaveLength(1);
  const claim = (receivedBefore = new Date(Date.now() + 1000)) =>
    claimOpenStripeEvents(database, { receivedBefore, limit: 50 });

  expect(await claim(new Date(Date.now() - 60_000))).toEqual([]);
  expect(await claim()).toEqual([event]);
  await database.update(stripeEvents).set({ attemptCount: 100 });
  expect(await claim()).toEqual([]);
  await database.update(stripeEvents).set({ attemptCount: 1 });
  await finishStripeEvent(database, { id: event.id, at: noon });
  expect(await claim()).toEqual([]);

  await deleteFinishedStripeEvents(database, { processedBefore: noon });
  expect(await database.$count(stripeEvents)).toBe(1);
  await deleteFinishedStripeEvents(database, { processedBefore: later });
  expect(await database.$count(stripeEvents)).toBe(0);
});

test('a plan paid after bought credits were used gives those credits back for later months', async () => {
  const { workspaceId } = await createAccount();
  const save = (payment: NewPayment) =>
    savePayments(database, {
      workspaceId,
      readAt: noon,
      account,
      invoiceIds: [payment.stripeInvoiceId],
      readPayment: () => payment,
    });
  await save({
    ...planPayment(`in_${randomUUID()}`),
    kind: 'credits',
    month: null,
    planKey: null,
    creditMicros: 5_000_000,
  });
  await database.transaction(async (transaction) => {
    const usage = { workspaceId, month: '2026-12-01' };
    await reserveSearchCredits(transaction, { ...usage, micros: 3_000_000 });
    await settleSearchCredits(transaction, {
      ...{ ...usage, kind: 'people' },
      releasedMicros: 3_000_000,
      spentMicros: 3_000_000,
    });
  });

  await save(planPayment(`in_${randomUUID()}`));

  expect(await findCredits(database, { workspaceId, month: '2027-01-01' })).toMatchObject({
    boughtMicros: 5_000_000,
  });
});

test('a plan and a reservation at the same moment both count', async () => {
  const { workspaceId } = await createAccount();
  await database.transaction((transaction) =>
    reserveSearchCredits(transaction, { workspaceId, month: '2026-12-01', micros: 1000 }),
  );
  const payment = planPayment(`in_${randomUUID()}`);

  await Promise.all([
    savePayments(database, {
      workspaceId,
      readAt: noon,
      account,
      invoiceIds: [payment.stripeInvoiceId],
      readPayment: () => payment,
    }),
    ...Array.from({ length: 10 }, () =>
      database.transaction((transaction) =>
        reserveSearchCredits(transaction, { workspaceId, month: '2026-12-01', micros: 1000 }),
      ),
    ),
  ]);

  const [month] = await database
    .select({ monthlyMicros: creditMonths.monthlyMicros })
    .from(creditMonths)
    .where(eq(creditMonths.workspaceId, workspaceId));
  expect(month).toEqual({ monthlyMicros: 10_000_000 });
});
