import { findWorkspaceByCustomer, savePayments } from '@swift-wing/database';
import type Stripe from 'stripe';
import type { SyncContext } from './billing-context.ts';
import { isRefusedByStripe, readId } from './create-stripe.ts';
import { describeFailure } from './log.ts';
import { isLive, readAccount } from './read-account.ts';
import { countPacks, readPayment } from './read-payment.ts';
import { readProgress } from './read-progress.ts';

const invoiceDays = 70;
const abandonedMs = 24 * 60 * 60_000;

type Owner = { id: string; name: string };

async function ignoreRefusal(act: () => Promise<unknown>) {
  try {
    await act();
  } catch (error) {
    if (!isRefusedByStripe(error)) {
      throw error;
    }
  }
}

async function readCustomer({ stripe }: SyncContext, customerId: string, { name }: Owner) {
  const customer = await stripe.customers.retrieve(customerId, {
    expand: ['invoice_settings.default_payment_method'],
  });
  if (customer.deleted) {
    return undefined;
  }
  if (customer.name !== name) {
    await stripe.customers.update(customerId, { name });
  }
  return customer;
}

async function isAbandoned(
  { now, plans, stripe }: SyncContext,
  invoice: Stripe.Invoice,
): Promise<boolean> {
  const { created, id, parent, status } = invoice;
  const isOld = created * 1000 < now().getTime() - abandonedMs;
  return (
    status === 'open' &&
    parent === null &&
    isOld &&
    countPacks({ invoice, plans }) > 0 &&
    (await readProgress({ stripe }, id)) !== 'processing'
  );
}

async function settleInvoice(context: SyncContext, invoice: Stripe.Invoice) {
  const { stripe } = context;
  const { billing_reason: reason, id, status } = invoice;
  if (status === 'draft' && reason === 'subscription_cycle') {
    await ignoreRefusal(() => stripe.invoices.finalizeInvoice(id, { auto_advance: true }));
    await ignoreRefusal(() => stripe.invoices.pay(id));
    return stripe.invoices.retrieve(id);
  }
  if (await isAbandoned(context, invoice)) {
    await ignoreRefusal(() => stripe.invoices.voidInvoice(id));
    return stripe.invoices.retrieve(id);
  }
  return invoice;
}

async function readInvoices(context: SyncContext, customer: string) {
  const since = Math.floor(context.now().getTime() / 1000) - invoiceDays * 24 * 60 * 60;
  const invoices: Stripe.Invoice[] = [];
  for await (const invoice of context.stripe.invoices.list({
    customer,
    created: { gte: since },
    limit: 100,
  })) {
    invoices.push(await settleInvoice(context, invoice));
  }
  return invoices;
}

async function findLiveSubscription({ log, stripe }: SyncContext, customer: string) {
  const live: Stripe.Subscription[] = [];
  for await (const subscription of stripe.subscriptions.list({
    customer,
    status: 'all',
    expand: ['data.default_payment_method'],
    limit: 100,
  })) {
    if (isLive(subscription.status)) {
      live.push(subscription);
    }
  }
  if (live.length > 1) {
    log('error', 'A customer has more than one plan. End all but the oldest in Stripe', {
      customer,
      subscriptions: live.map(({ id }) => id),
    });
  }
  return live.toSorted((one, other) => one.created - other.created)[0];
}

type Method = Stripe.PaymentMethod | string;

async function findNewestMethod({ stripe }: SyncContext, customer: string): Promise<Method | null> {
  const { data } = await stripe.customers.listPaymentMethods(customer, { limit: 1 });
  return data[0] ?? null;
}

async function settleMethod(
  context: SyncContext,
  customer: Stripe.Customer,
  subscription: Stripe.Subscription | undefined,
) {
  const saved = customer.invoice_settings.default_payment_method;
  const used = subscription?.default_payment_method ?? null;
  const method = saved ?? used ?? (await findNewestMethod(context, customer.id));
  if (method === null) {
    return null;
  }
  const known =
    typeof method === 'string' ? await context.stripe.paymentMethods.retrieve(method) : method;
  if (saved === null) {
    await context.stripe.customers.update(customer.id, {
      invoice_settings: { default_payment_method: known.id },
    });
  }
  if (subscription !== undefined && readId(used) !== known.id) {
    await context.stripe.subscriptions.update(subscription.id, {
      default_payment_method: known.id,
    });
  }
  return known;
}

function listPaid(invoices: readonly Stripe.Invoice[]) {
  const paidAt = ({ created, status_transitions: { paid_at: at } }: Stripe.Invoice) =>
    at ?? created;
  return invoices
    .filter(({ status }) => status === 'paid')
    .toSorted((one, other) => paidAt(one) - paidAt(other) || one.created - other.created);
}

async function announce({ log, onCreditsAdded }: SyncContext, workspaceId: string) {
  try {
    await onCreditsAdded(workspaceId);
  } catch (error) {
    log('warn', 'Paused runs were not resumed at once', {
      workspaceId,
      reason: describeFailure(error),
    });
  }
}

export async function syncBilling(context: SyncContext, customerId: string): Promise<void> {
  const { database, log, now, plans } = context;
  const workspace = await findWorkspaceByCustomer(database, customerId);
  if (workspace === undefined) {
    return;
  }
  const readAt = now();
  const customer = await readCustomer(context, customerId, workspace);
  if (customer === undefined) {
    log('error', 'The Stripe customer of a workspace was deleted', { customer: customerId });
    return;
  }
  const invoices = await readInvoices(context, customerId);
  const subscription = await findLiveSubscription(context, customerId);
  const method = await settleMethod(context, customer, subscription);
  const paid = new Map(listPaid(invoices).map((invoice) => [invoice.id, invoice]));
  const { inserted, hasPlanChanged } = await savePayments(database, {
    workspaceId: workspace.id,
    readAt,
    account: readAccount({ invoices, method, plans, subscription }),
    invoiceIds: [...paid.keys()],
    readPayment: (invoiceId, saved) => {
      const invoice = paid.get(invoiceId);
      return invoice === undefined ? undefined : readPayment({ invoice, plans, saved });
    },
  });
  if (inserted.length > 0 || hasPlanChanged) {
    await announce(context, workspace.id);
  }
}
