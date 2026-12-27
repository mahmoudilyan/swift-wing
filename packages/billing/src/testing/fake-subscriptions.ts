import { monthAfter, monthOf } from '@swift-wing/shared';
import { shareOfMonth } from '../read-payment.ts';
import type { FakeInvoices } from './fake-invoices.ts';
import { refuse, take } from './fake-store.ts';
import type { FakeLine, FakeStore, FakeSubscription } from './fake-store.ts';

export type FakeSubscriptions = ReturnType<typeof createSubscriptions>;

export function createSubscriptions(store: FakeStore, invoices: FakeInvoices) {
  function nextMonth(at: number) {
    return Date.parse(monthAfter(monthOf(new Date(at * 1000)))) / 1000;
  }

  function charge(price: string, period: FakeLine['period']) {
    const { unit_amount: amount } = take(store.prices, price);
    return invoices.createLine(
      price,
      Math.round((amount ?? 0) * shareOfMonth(period.start, period.end)),
      { period },
    );
  }

  function start({
    anchor,
    customer,
    method,
    price,
  }: {
    anchor: number;
    customer: string;
    method: string;
    price: string;
  }) {
    const now = store.time();
    const end = now < anchor ? anchor : nextMonth(now);
    const subscription: FakeSubscription = {
      id: store.createId('sub'),
      object: 'subscription',
      cancel_at: null,
      cancel_at_period_end: false,
      created: now,
      customer,
      default_payment_method: method,
      items: {
        object: 'list',
        data: [
          {
            id: store.createId('si'),
            object: 'subscription_item',
            current_period_start: now,
            current_period_end: end,
            price: take(store.prices, price),
            quantity: 1,
          },
        ],
      },
      latest_invoice: null,
      metadata: {},
      pending_update: null,
      status: 'active',
    };
    store.subscriptions.set(subscription.id, subscription);
    store.announce('customer.subscription.created', subscription);
    const invoice = invoices.create({
      billingReason: 'subscription_create',
      customer,
      lines: [charge(price, { start: now, end })],
      subscription,
    });
    invoices.finalize(invoice.id);
    invoices.pay(invoice.id);
    return subscription;
  }

  function listChanges(subscription: FakeSubscription, price: string, at: number) {
    const [item] = subscription.items.data;
    const period = { start: at, end: item.current_period_end };
    const credit = charge(store.lastBilled.get(subscription.id) ?? item.price.id, period);
    return [{ ...credit, amount: -credit.amount }, charge(price, period)];
  }

  function preview(subscriptionId: string, price: string, at: number) {
    const lines = listChanges(take(store.subscriptions, subscriptionId), price, at);
    const total = lines.reduce((sum, { amount }) => sum + amount, 0);
    return {
      object: 'invoice',
      amount_due: Math.max(0, total),
      total,
      lines: { object: 'list', data: lines, has_more: false },
    };
  }

  function upgrade(subscription: FakeSubscription, price: string, at: number) {
    const [item] = subscription.items.data;
    const previous = store.invoices.get(subscription.latest_invoice ?? '');
    if (subscription.pending_update !== null && previous?.status === 'open') {
      invoices.voidInvoice(previous.id);
    }
    const lines = listChanges(subscription, price, at);
    subscription.pending_update = {
      expires_at: item.current_period_end,
      subscription_items: [{ price }],
    };
    const invoice = invoices.create({
      billingReason: 'subscription_update',
      customer: subscription.customer,
      lines,
      subscription,
    });
    invoices.finalize(invoice.id);
    try {
      invoices.pay(invoice.id);
    } catch {
      store.announce('customer.subscription.updated', subscription);
    }
    return subscription;
  }

  function setPrice(subscription: FakeSubscription, price: string) {
    subscription.items.data[0].price = take(store.prices, price);
  }

  function cancel(subscriptionId: string) {
    const subscription = take(store.subscriptions, subscriptionId);
    if (subscription.status === 'canceled') {
      throw refuse('This subscription has ended');
    }
    subscription.status = 'canceled';
    store.announce('customer.subscription.deleted', subscription);
    return subscription;
  }

  function renew(subscription: FakeSubscription) {
    const [item] = subscription.items.data;
    const start = item.current_period_end;
    const endsAt = subscription.cancel_at ?? (subscription.cancel_at_period_end ? start : null);
    if (endsAt !== null && endsAt <= start) {
      cancel(subscription.id);
      return;
    }
    item.current_period_start = start;
    item.current_period_end = nextMonth(start);
    invoices.create({
      billingReason: 'subscription_cycle',
      customer: subscription.customer,
      lines: [charge(item.price.id, { start, end: item.current_period_end })],
      subscription,
    });
    store.announce('customer.subscription.updated', subscription);
  }

  function renewAll() {
    for (const subscription of store.subscriptions.values()) {
      while (
        subscription.status !== 'canceled' &&
        subscription.items.data[0].current_period_end <= store.time()
      ) {
        renew(subscription);
      }
    }
  }

  return { cancel, preview, renewAll, setPrice, start, upgrade };
}
