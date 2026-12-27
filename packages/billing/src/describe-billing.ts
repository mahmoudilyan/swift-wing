import { findPayment, listPayments } from '@swift-wing/database';
import type { Credits, Payment } from '@swift-wing/database';
import { creditPacks, lastDayOf, monthOf } from '@swift-wing/shared';
import type { Billing, BillingInvoice, BuyingBlock } from '@swift-wing/shared';
import type { BillingContext, SyncContext } from './billing-context.ts';
import { readId } from './create-stripe.ts';
import type { Catalog, CatalogPlan } from './load-catalog.ts';
import { describeFailure } from './log.ts';
import { readProgress } from './read-progress.ts';
import { findCreditPrice, findStatus, readSituation } from './read-situation.ts';
import type { Situation } from './read-situation.ts';
import { syncBilling } from './sync-billing.ts';

const microsPerCredit = 1000;
const fewInvoices = 12;
const mostInvoices = 200;

export type BillingRequest = {
  workspaceId: string;
  isAdmin: boolean;
  checkoutId?: string | undefined;
  hasAllInvoices?: boolean;
};

export function describeUsage(credits: Credits) {
  const { allowanceMicros, boughtMicros, monthlyMicros, searchSpentMicros, spentMicros } = credits;
  const used = Math.ceil(spentMicros / microsPerCredit);
  const search = Math.min(used, Math.round(searchSpentMicros / microsPerCredit));
  const total = allowanceMicros === null ? null : Math.floor(allowanceMicros / microsPerCredit);
  const left = total === null ? null : Math.max(0, total - used);
  const boughtUsed = Math.max(0, spentMicros - (monthlyMicros ?? spentMicros));
  const bought = Math.max(0, Math.floor((boughtMicros - boughtUsed) / microsPerCredit));
  return {
    total,
    left,
    used,
    lookups: used - search,
    search,
    boughtLeft: Math.min(left ?? 0, bought),
  };
}

export function findNextCredits(
  { freeCredits, nextKey }: Pick<Situation, 'freeCredits' | 'nextKey'>,
  { plans }: SyncContext['plans'],
) {
  if (freeCredits === null) {
    return null;
  }
  const next = plans.find(({ key }) => key === nextKey);
  return Math.max(freeCredits, next?.monthlyCredits ?? 0);
}

export function findBuyingBlock(
  situation: Situation,
  catalog: Catalog | undefined,
  isAdmin: boolean,
): BuyingBlock | null {
  if (situation.freeCredits === null) {
    return 'no_limit';
  }
  if (!isAdmin) {
    return 'not_admin';
  }
  return catalog === undefined || findCreditPrice(catalog, situation) === null
    ? 'unavailable'
    : null;
}

function describePlanState(plan: CatalogPlan, { current, freeCredits, nextKey }: Situation) {
  if (plan.key === current?.key) {
    return 'current';
  }
  if (plan.key === nextKey) {
    return 'next';
  }
  return (freeCredits ?? 0) >= plan.monthlyCredits ? 'covered' : 'available';
}

function describePlans(catalog: Catalog | undefined, situation: Situation): Billing['plans'] {
  if (catalog === undefined || situation.freeCredits === null) {
    return [];
  }
  return catalog.plans
    .map((plan) => ({ ...plan, state: describePlanState(plan, situation) }) as const)
    .filter(({ retired, state }) => !retired || state === 'current' || state === 'next')
    .map(({ creditPrice, key, monthlyCredits, monthlyPrice, name, state }) => ({
      key,
      name,
      monthlyCredits,
      monthlyPrice,
      creditPrice,
      state,
    }));
}

function describeCurrent(
  { account, current, nextKey }: Situation,
  { plans }: SyncContext['plans'],
): Billing['current'] {
  if (current === undefined) {
    return null;
  }
  const cancelsAt = account?.cancelsAt ?? null;
  const next = plans.find(({ key }) => key === nextKey);
  return {
    key: current.key,
    name: current.name,
    endsOn: cancelsAt === null ? null : lastDayOf(monthOf(new Date(cancelsAt.getTime() - 1))),
    nextPlanName: next === undefined || next.key === current.key ? null : next.name,
  };
}

function describeRefund({ amountPaid, amountRefunded }: Payment): BillingInvoice['refunded'] {
  if (amountRefunded === 0) {
    return 'none';
  }
  return amountRefunded < amountPaid ? 'partly' : 'fully';
}

function describeInvoice(payment: Payment): BillingInvoice {
  const { amountPaid, creditMicros, currency, id, kind, month, paidAt } = payment;
  return {
    id,
    paidAt: paidAt.toISOString(),
    kind,
    planName: payment.planName,
    previousPlanName: payment.previousPlanName,
    month,
    credits: creditMicros / microsPerCredit,
    amountPaid,
    currency,
    refunded: describeRefund(payment),
  };
}

function describeMethod({ account }: Situation): Billing['paymentMethod'] {
  const type = account?.paymentMethodType ?? null;
  return type === null
    ? null
    : { type, brand: account?.cardBrand ?? null, lastFour: account?.cardLastFour ?? null };
}

async function readCheckout(
  context: BillingContext,
  { checkoutId, workspaceId }: BillingRequest,
): Promise<Billing['checkout']> {
  if (checkoutId === undefined) {
    return null;
  }
  const { database, stripe } = context;
  const session = await stripe.checkout.sessions.retrieve(checkoutId);
  const { account } = await readSituation(context, workspaceId);
  const customer = readId(session.customer);
  if (
    customer === null ||
    customer !== account?.stripeCustomerId ||
    session.status !== 'complete'
  ) {
    return null;
  }
  await syncBilling(context, customer);
  const stripeInvoiceId = readId(session.invoice);
  const payment =
    stripeInvoiceId === null
      ? undefined
      : await findPayment(database, { workspaceId, stripeInvoiceId });
  if (payment === undefined) {
    return { state: 'processing', planName: null, credits: null };
  }
  const { creditMicros, kind, planName } = payment;
  return {
    state: 'paid',
    planName,
    credits: kind === 'credits' ? creditMicros / microsPerCredit : null,
  };
}

async function orElse<Value>(
  { log }: BillingContext,
  ask: () => Promise<Value>,
  fallback: Value,
): Promise<Value> {
  try {
    return await ask();
  } catch (error) {
    log('warn', 'A part of the billing page could not be read', {
      reason: describeFailure(error),
    });
    return fallback;
  }
}

function describeCredits(situation: Situation, plans: SyncContext['plans']): Billing['credits'] {
  return {
    ...describeUsage(situation.credits),
    free: situation.freeCredits,
    next: findNextCredits(situation, plans),
  };
}

export async function describeBillingNotSetUp(
  context: Pick<SyncContext, 'database' | 'now'>,
  { isAdmin, workspaceId }: BillingRequest,
): Promise<Billing> {
  const plans = { plans: [], creditPriceWithoutPlanId: null };
  const situation = await readSituation({ ...context, plans }, workspaceId);
  return {
    setup: 'not_set_up',
    isAdmin,
    canBuyCredits: false,
    isTaxExtra: false,
    month: situation.month,
    renewsOn: situation.renewsOn,
    credits: describeCredits(situation, plans),
    currency: null,
    plans: [],
    current: null,
    status: 'none',
    packs: [],
    paymentMethod: null,
    invoices: [],
    hasMoreInvoices: false,
    checkout: null,
  };
}

async function readInvoices(
  { database }: BillingContext,
  { hasAllInvoices = false, isAdmin, workspaceId }: BillingRequest,
) {
  if (!isAdmin) {
    return { invoices: [], hasMoreInvoices: false };
  }
  const limit = hasAllInvoices ? mostInvoices : fewInvoices;
  const payments = await listPayments(database, { workspaceId, limit: limit + 1 });
  return {
    invoices: payments.slice(0, limit).map((payment) => describeInvoice(payment)),
    hasMoreInvoices: !hasAllInvoices && payments.length > limit,
  };
}

function describePacks(catalog: Catalog | undefined, situation: Situation): Billing['packs'] {
  const price = catalog === undefined ? null : findCreditPrice(catalog, situation);
  return price === null || situation.freeCredits === null
    ? []
    : creditPacks.map((credits) => ({
        credits,
        price: (price.amount * credits) / microsPerCredit,
      }));
}

async function readStatus(context: BillingContext, situation: Situation) {
  const invoice = situation.account?.openInvoiceId ?? null;
  const progress =
    invoice === null
      ? 'stopped'
      : await orElse(context, () => readProgress(context, invoice), 'stopped');
  return findStatus(situation, progress === 'confirming');
}

export async function describeBilling(
  context: BillingContext,
  request: BillingRequest,
): Promise<Billing> {
  const { catalog: prices, isTaxOn, plans } = context;
  const { isAdmin, workspaceId } = request;
  const checkout = await orElse(context, () => readCheckout(context, request), null);
  const [catalog, situation, invoices] = await Promise.all([
    prices.load().catch(() => undefined),
    readSituation(context, workspaceId),
    readInvoices(context, request),
  ]);
  return {
    setup: catalog === undefined ? 'unreachable' : 'ready',
    isAdmin,
    canBuyCredits: findBuyingBlock(situation, catalog, isAdmin) === null,
    isTaxExtra: isTaxOn,
    month: situation.month,
    renewsOn: situation.renewsOn,
    credits: describeCredits(situation, plans),
    currency: catalog?.currency ?? null,
    plans: describePlans(catalog, situation),
    current: describeCurrent(situation, plans),
    status: await readStatus(context, situation),
    packs: isAdmin ? describePacks(catalog, situation) : [],
    paymentMethod: isAdmin ? describeMethod(situation) : null,
    ...invoices,
    checkout,
  };
}

export async function describeSummary(
  context: Pick<BillingContext, 'catalog' | 'database' | 'now' | 'plans'>,
  { isAdmin, workspaceId }: BillingRequest,
) {
  const [situation, catalog] = await Promise.all([
    readSituation(context, workspaceId),
    context.catalog.peek(),
  ]);
  const next = findNextCredits(situation, context.plans);
  return {
    planName: situation.current?.name ?? null,
    nextMicros: next === null ? null : next * microsPerCredit,
    buyingBlock: findBuyingBlock(situation, catalog, isAdmin),
  };
}
