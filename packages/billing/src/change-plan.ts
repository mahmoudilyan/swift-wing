import type { PlanChange, PlanChangeAnswer, PlanPreview } from '@swift-wing/shared';
import { monthOf } from '@swift-wing/shared';
import type Stripe from 'stripe';
import type { BillingContext, Buyer } from './billing-context.ts';
import { BillingError } from './billing-error.ts';
import { reachStripe, readId, readStripeError } from './create-stripe.ts';
import { ensureCustomer } from './customer.ts';
import type { CatalogPlan } from './load-catalog.ts';
import { describeFailure } from './log.ts';
import { openPlanCheckout } from './open-checkout.ts';
import { cancelInvoice, findPaymentPage, sendPayment, syncAfterPayment } from './pay-in-place.ts';
import { clearedEnd, isLive, readItem } from './read-account.ts';
import { creditsOfShare, shareOfMonth } from './read-payment.ts';
import { readProgress } from './read-progress.ts';
import { isBigger, readSituation } from './read-situation.ts';
import type { Situation } from './read-situation.ts';
import { syncBilling } from './sync-billing.ts';

const oldestPreviewSeconds = 15 * 60;

type Subscribed = { customer: string; subscriptionId: string };

type Choice = { plan: CatalogPlan; situation: Situation } & (
  { kind: 'start' } | ({ kind: 'bigger' | 'smaller'; current: CatalogPlan } & Subscribed)
);

function refuseChoice({ current, freeCredits, nextKey }: Situation, plan: CatalogPlan) {
  if (freeCredits === null) {
    throw new BillingError('cannot_buy');
  }
  if (plan.key === current?.key || plan.key === nextKey) {
    throw new BillingError('plan_unchanged');
  }
  if (freeCredits >= plan.monthlyCredits) {
    throw new BillingError('plan_covered');
  }
}

async function readChoice(
  context: BillingContext,
  { planKey, workspaceId }: { planKey: string; workspaceId: string },
): Promise<Choice> {
  const { plans } = await context.catalog.load();
  const plan = plans.find(({ key, retired }) => key === planKey && !retired);
  if (plan === undefined) {
    throw new BillingError('no_plan');
  }
  const situation = await readSituation(context, workspaceId);
  refuseChoice(situation, plan);
  const { account, current, isPaid } = situation;
  if (account === undefined || current === undefined) {
    return { kind: 'start', plan, situation };
  }
  const known = plans.find(({ key }) => key === current.key);
  const subscriptionId = account.stripeSubscriptionId;
  if (!isPaid || known === undefined || subscriptionId === null) {
    throw new BillingError('payment_due');
  }
  return {
    kind: isBigger(plan, known) ? 'bigger' : 'smaller',
    plan,
    situation,
    current: known,
    customer: account.stripeCustomerId,
    subscriptionId,
  };
}

function toSeconds(day: string) {
  return Date.parse(day) / 1000;
}

async function previewUpgrade(
  { stripe }: BillingContext,
  { customer, subscriptionId }: Subscribed,
  { priceId, prorationDate }: { priceId: string; prorationDate: number },
) {
  const { id } = readItem(await stripe.subscriptions.retrieve(subscriptionId));
  const { amount_due: amountDue } = await stripe.invoices.createPreview({
    customer,
    subscription: subscriptionId,
    subscription_details: {
      items: [{ id, price: priceId }],
      proration_behavior: 'always_invoice',
      proration_date: prorationDate,
    },
  });
  return { amountDue, itemId: id };
}

export async function previewPlan(
  context: BillingContext,
  request: { planKey: string; workspaceId: string },
): Promise<PlanPreview> {
  const choice = await readChoice(context, request);
  const { kind, plan, situation } = choice;
  const now = Math.floor(context.now().getTime() / 1000);
  const share = shareOfMonth(now, toSeconds(situation.renewsOn));
  const base = {
    kind,
    monthlyPrice: plan.monthlyPrice,
    monthlyCredits: plan.monthlyCredits,
    startsOn: situation.renewsOn,
  };
  if (kind === 'start') {
    return {
      ...base,
      amountDue: Math.round(plan.monthlyPrice * share),
      creditsAdded: creditsOfShare(plan.monthlyCredits, share),
      prorationDate: null,
    };
  }
  if (kind === 'smaller') {
    return { ...base, amountDue: 0, creditsAdded: 0, prorationDate: null };
  }
  const { amountDue } = await reachStripe(() =>
    previewUpgrade(context, choice, { priceId: plan.priceId, prorationDate: now }),
  );
  return {
    ...base,
    amountDue,
    creditsAdded: creditsOfShare(plan.monthlyCredits - choice.current.monthlyCredits, share),
    prorationDate: now,
  };
}

export async function setNextPlan(
  context: BillingContext,
  { customer, subscriptionId }: Subscribed,
  priceId: string,
): Promise<void> {
  const { stripe } = context;
  await reachStripe(async () => {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    await stripe.subscriptions.update(subscriptionId, {
      items: [{ id: readItem(subscription).id, price: priceId }],
      proration_behavior: 'none',
      ...clearedEnd(subscription),
    });
    await syncBilling(context, customer);
  });
}

async function clearEnd({ log, stripe }: BillingContext, subscription: Stripe.Subscription) {
  const change = clearedEnd(subscription);
  if (Object.keys(change).length > 0) {
    try {
      await stripe.subscriptions.update(subscription.id, change);
    } catch (error) {
      log('error', 'A plan was paid for but still ends', {
        subscription: subscription.id,
        reason: describeFailure(error),
      });
    }
  }
}

function checkPreviewDate({ now }: BillingContext, prorationDate: number | null) {
  const at = now();
  const age = at.getTime() / 1000 - (prorationDate ?? 0);
  if (
    prorationDate === null ||
    age > oldestPreviewSeconds ||
    age < -60 ||
    monthOf(new Date(prorationDate * 1000)) !== monthOf(at)
  ) {
    throw new BillingError('price_changed');
  }
  return prorationDate;
}

type Upgrade = Subscribed & { idempotencyKey: string; itemId: string; prorationDate: number };

async function payUpgrade(
  context: BillingContext,
  { customer, idempotencyKey, itemId, prorationDate, subscriptionId }: Upgrade,
  priceId: string,
) {
  try {
    return await sendPayment(context, customer, () =>
      context.stripe.subscriptions.update(
        subscriptionId,
        {
          items: [{ id: itemId, price: priceId }],
          proration_behavior: 'always_invoice',
          proration_date: prorationDate,
          payment_behavior: 'pending_if_incomplete',
          expand: ['latest_invoice'],
        },
        { idempotencyKey },
      ),
    );
  } catch (error) {
    const failure = readStripeError(error);
    if (failure === undefined) {
      throw error;
    }
    throw new BillingError(
      failure.kind === 'declined' ? 'card_declined' : 'billing_unreachable',
      error,
    );
  }
}

async function settlePendingUpgrade(
  context: BillingContext,
  { customer, invoice }: { customer: string; invoice: string },
): Promise<PlanChangeAnswer> {
  const progress = await reachStripe(() => readProgress(context, invoice));
  if (progress === 'confirming') {
    return { status: 'redirect', url: await reachStripe(() => findPaymentPage(context, invoice)) };
  }
  if (progress === 'stopped') {
    await cancelInvoice(context, invoice);
  }
  await syncAfterPayment(context, customer);
  if (progress === 'stopped') {
    throw new BillingError('card_declined');
  }
  return { status: 'processing' };
}

async function upgrade(
  context: BillingContext,
  choice: Subscribed & { plan: CatalogPlan; situation: Situation },
  change: PlanChange,
): Promise<PlanChangeAnswer> {
  const { customer, plan, subscriptionId } = choice;
  const prorationDate = checkPreviewDate(context, change.prorationDate);
  const { amountDue, itemId } = await reachStripe(() =>
    previewUpgrade(context, choice, { priceId: plan.priceId, prorationDate }),
  );
  if (amountDue !== change.amountDue) {
    throw new BillingError('price_changed');
  }
  const updated = await payUpgrade(
    context,
    {
      customer,
      idempotencyKey: `plan-${choice.situation.account?.workspaceId ?? customer}-${plan.key}-${prorationDate}`,
      itemId,
      prorationDate,
      subscriptionId,
    },
    plan.priceId,
  );
  const invoice = readId(updated.latest_invoice);
  if (updated.pending_update !== null && invoice !== null) {
    return settlePendingUpgrade(context, { customer, invoice });
  }
  await clearEnd(context, updated);
  await syncAfterPayment(context, customer);
  return { status: 'changed' };
}

async function startPlan(context: BillingContext, buyer: Buyer, priceId: string) {
  const customer = await ensureCustomer(context, buyer);
  await reachStripe(() => syncBilling(context, customer));
  const { account } = await readSituation(context, buyer.workspaceId);
  if (isLive(account?.subscriptionStatus ?? null)) {
    throw new BillingError('price_changed');
  }
  return openPlanCheckout(context, customer, priceId);
}

export async function changePlan(
  context: BillingContext,
  buyer: Buyer,
  change: PlanChange,
): Promise<PlanChangeAnswer> {
  const { planKey } = change;
  const choice = await readChoice(context, { planKey, workspaceId: buyer.workspaceId });
  if (choice.kind === 'start') {
    return { status: 'redirect', url: await startPlan(context, buyer, choice.plan.priceId) };
  }
  if (choice.kind === 'smaller') {
    await setNextPlan(context, choice, choice.plan.priceId);
    return { status: 'changed' };
  }
  return upgrade(context, choice, change);
}

export async function keepPlan(
  context: BillingContext,
  workspaceId: string,
): Promise<PlanChangeAnswer> {
  const { account, current } = await readSituation(context, workspaceId);
  const plan = context.plans.plans.find(({ key }) => key === current?.key);
  const subscriptionId = account?.stripeSubscriptionId ?? null;
  if (account === undefined || subscriptionId === null || plan === undefined) {
    throw new BillingError('nothing_to_cancel');
  }
  await setNextPlan(context, { customer: account.stripeCustomerId, subscriptionId }, plan.priceId);
  return { status: 'changed' };
}
