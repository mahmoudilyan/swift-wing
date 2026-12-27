import type { AccountState } from '@swift-wing/database';
import type Stripe from 'stripe';
import { readId } from './create-stripe.ts';
import { findPlanByPrice } from './plans.ts';
import type { Plans } from './plans.ts';

const liveStatuses: readonly string[] = ['active', 'past_due', 'unpaid', 'incomplete'];

export function isLive(status: string | null) {
  return status !== null && liveStatuses.includes(status);
}

function toDate(seconds: number | null | undefined) {
  return typeof seconds === 'number' ? new Date(seconds * 1000) : null;
}

export function readItem(subscription: Stripe.Subscription) {
  const [item] = subscription.items.data;
  if (item === undefined) {
    throw new Error(`Subscription ${subscription.id} has no item`);
  }
  return item;
}

function readCancelDate(subscription: Stripe.Subscription, periodEnd: number) {
  if (subscription.cancel_at !== null) {
    return toDate(subscription.cancel_at);
  }
  return subscription.cancel_at_period_end ? toDate(periodEnd) : null;
}

function readSubscription(subscription: Stripe.Subscription | undefined, plans: Plans) {
  if (subscription === undefined) {
    return {
      stripeSubscriptionId: null,
      subscriptionStatus: null,
      planKey: null,
      currentPeriodEnd: null,
      cancelsAt: null,
    };
  }
  const item = readItem(subscription);
  return {
    stripeSubscriptionId: subscription.id,
    subscriptionStatus: subscription.status,
    planKey: findPlanByPrice(plans, item.price.id)?.key ?? null,
    currentPeriodEnd: toDate(item.current_period_end),
    cancelsAt: readCancelDate(subscription, item.current_period_end),
  };
}

function readMethod(method: Stripe.PaymentMethod | null) {
  if (method === null) {
    return { paymentMethodId: null, paymentMethodType: null, cardBrand: null, cardLastFour: null };
  }
  const { card, id, type } = method;
  return {
    paymentMethodId: id,
    paymentMethodType: type,
    cardBrand: card?.brand ?? null,
    cardLastFour: card?.last4 ?? null,
  };
}

export function readAccount({
  invoices,
  method,
  plans,
  subscription,
}: {
  invoices: readonly Stripe.Invoice[];
  method: Stripe.PaymentMethod | null;
  plans: Plans;
  subscription: Stripe.Subscription | undefined;
}): AccountState {
  const [open] = invoices
    .filter(({ status }) => status === 'open')
    .toSorted((one, other) => other.created - one.created);
  return {
    ...readSubscription(subscription, plans),
    ...readMethod(method),
    openInvoiceId: readId(open),
  };
}

export function clearedEnd(subscription: Stripe.Subscription): Stripe.SubscriptionUpdateParams {
  if (subscription.cancel_at_period_end) {
    return { cancel_at_period_end: false };
  }
  return subscription.cancel_at === null ? {} : { cancel_at: '' };
}
