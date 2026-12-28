import { FakeStripeError, refuse, take } from './fake-store.ts';
import type { FakeInvoice, FakeLine, FakeStore, FakeSubscription } from './fake-store.ts';

type NewInvoice = {
  customer: string;
  billingReason: string;
  lines?: FakeLine[];
  method?: string | null;
  subscription?: FakeSubscription;
};

export type FakeInvoices = ReturnType<typeof createInvoices>;

export function createInvoices(store: FakeStore) {
  function createLine(
    price: string,
    amount: number,
    { period, quantity = 1 }: { period?: FakeLine['period']; quantity?: number } = {},
  ): FakeLine {
    const now = store.time();
    return {
      id: store.createId('il'),
      object: 'line_item',
      amount,
      period: period ?? { start: now, end: now },
      pricing: { type: 'price_details', price_details: { price } },
      quantity,
    };
  }

  function count(invoice: FakeInvoice) {
    const total = invoice.lines.data.reduce((sum, { amount }) => sum + amount, 0);
    invoice.total = total;
    invoice.amount_due = Math.max(0, total);
  }

  function create({ billingReason, customer, lines = [], method, subscription }: NewInvoice) {
    const [line] = lines;
    const invoice: FakeInvoice = {
      id: store.createId('in'),
      object: 'invoice',
      amount_due: 0,
      amount_paid: 0,
      billing_reason: billingReason,
      created: store.time(),
      currency: store.prices.get(line?.pricing.price_details.price ?? '')?.currency ?? 'usd',
      customer,
      default_payment_method: method ?? null,
      hosted_invoice_url: null,
      invoice_pdf: null,
      lines: { object: 'list', data: lines, has_more: false },
      parent:
        subscription === undefined
          ? null
          : {
              type: 'subscription_details',
              subscription_details: { subscription: subscription.id },
            },
      status: 'draft',
      status_transitions: { finalized_at: null, paid_at: null },
      total: 0,
    };
    count(invoice);
    store.invoices.set(invoice.id, invoice);
    if (subscription !== undefined) {
      subscription.latest_invoice = invoice.id;
    }
    store.announce('invoice.created', invoice);
    return invoice;
  }

  function addPrice(invoiceId: string, priceId: string, quantity: number) {
    const invoice = take(store.invoices, invoiceId);
    const price = take(store.prices, priceId);
    if (invoice.status !== 'draft') {
      throw refuse('This invoice is no longer a draft');
    }
    const line = createLine(priceId, (price.unit_amount ?? 0) * quantity, { quantity });
    invoice.lines.data.push(line);
    invoice.currency = price.currency;
    count(invoice);
    return line;
  }

  function finalize(invoiceId: string) {
    const invoice = take(store.invoices, invoiceId);
    if (invoice.status !== 'draft') {
      throw refuse('This invoice is already finalized');
    }
    const intent = {
      id: store.createId('pi'),
      object: 'payment_intent',
      amount: invoice.amount_due,
      customer: invoice.customer,
      status: 'requires_payment_method',
    } as const;
    store.intents.set(intent.id, { ...intent });
    const id = store.createId('inpay');
    store.invoicePayments.set(id, {
      id,
      object: 'invoice_payment',
      invoice: invoiceId,
      payment: { type: 'payment_intent', payment_intent: intent.id },
      status: 'open',
    });
    invoice.status = 'open';
    invoice.status_transitions.finalized_at = store.time();
    invoice.hosted_invoice_url = `https://invoice.stripe.com/i/${invoiceId}`;
    invoice.invoice_pdf = `https://pay.stripe.com/invoice/${invoiceId}/pdf`;
    return invoice;
  }

  function findIntent(invoiceId: string) {
    const found = [...store.invoicePayments.values()].find(({ invoice }) => invoice === invoiceId);
    return take(store.intents, found?.payment.payment_intent);
  }

  function applyPayment(subscription: FakeSubscription, invoice: FakeInvoice) {
    const pending = subscription.pending_update;
    const [item] = subscription.items.data;
    if (pending !== null && subscription.latest_invoice === invoice.id) {
      item.price = take(store.prices, pending.subscription_items[0]?.price);
      subscription.pending_update = null;
      store.announce('customer.subscription.pending_update_applied', subscription);
    }
    if (subscription.status === 'past_due') {
      subscription.status = 'active';
    }
    store.lastBilled.set(subscription.id, item.price.id);
    store.announce('customer.subscription.updated', subscription);
  }

  function markPaid(invoice: FakeInvoice) {
    const intent = findIntent(invoice.id);
    intent.status = 'succeeded';
    invoice.status = 'paid';
    invoice.amount_paid = invoice.amount_due;
    invoice.status_transitions.paid_at = store.time();
    const charge = {
      id: store.createId('ch'),
      object: 'charge',
      amount: invoice.amount_due,
      amount_refunded: 0,
      customer: invoice.customer,
      payment_intent: intent.id,
    } as const;
    store.charges.set(charge.id, { ...charge });
    if (invoice.parent !== null) {
      applyPayment(
        take(store.subscriptions, invoice.parent.subscription_details.subscription),
        invoice,
      );
    }
    store.announce('invoice.paid', invoice);
    return invoice;
  }

  function findMethod(invoice: FakeInvoice) {
    const subscription = store.subscriptions.get(
      invoice.parent?.subscription_details.subscription ?? '',
    );
    return (
      invoice.default_payment_method ??
      subscription?.default_payment_method ??
      take(store.customers, invoice.customer).invoice_settings.default_payment_method
    );
  }

  function markFailed(invoice: FakeInvoice) {
    const subscription = store.subscriptions.get(
      invoice.parent?.subscription_details.subscription ?? '',
    );
    if (subscription?.status === 'active' && subscription.pending_update === null) {
      subscription.status = 'past_due';
      store.announce('customer.subscription.updated', subscription);
    }
  }

  function pay(invoiceId: string, method?: string) {
    const invoice = take(store.invoices, invoiceId);
    if (invoice.status !== 'open') {
      throw refuse(`Invoice is already ${invoice.status}`);
    }
    const behaviour = store.behaviours.get(method ?? findMethod(invoice) ?? '');
    if (behaviour === 'ok') {
      return markPaid(invoice);
    }
    const intent = findIntent(invoiceId);
    if (behaviour === 'slow') {
      intent.status = 'processing';
      return invoice;
    }
    markFailed(invoice);
    if (behaviour === 'requires_action') {
      intent.status = 'requires_action';
      store.announce('invoice.payment_action_required', invoice);
      throw new FakeStripeError(
        402,
        'card_error',
        'This payment needs more from the customer',
        'invoice_payment_intent_requires_action',
      );
    }
    intent.status = 'requires_payment_method';
    store.announce('invoice.payment_failed', invoice);
    throw new FakeStripeError(402, 'card_error', 'Your card was declined.', 'card_declined');
  }

  function voidInvoice(invoiceId: string) {
    const invoice = take(store.invoices, invoiceId);
    if (invoice.status !== 'open') {
      throw refuse(`An invoice that is ${invoice.status} cannot be voided`);
    }
    invoice.status = 'void';
    const subscription = store.subscriptions.get(
      invoice.parent?.subscription_details.subscription ?? '',
    );
    if (subscription?.latest_invoice === invoiceId && subscription.pending_update !== null) {
      subscription.pending_update = null;
      store.announce('customer.subscription.pending_update_expired', subscription);
    }
    store.announce('invoice.voided', invoice);
    return invoice;
  }

  function remove(invoiceId: string) {
    if (take(store.invoices, invoiceId).status !== 'draft') {
      throw refuse('Only drafts can be deleted');
    }
    store.invoices.delete(invoiceId);
    return { id: invoiceId, object: 'invoice', deleted: true };
  }

  return { addPrice, create, createLine, finalize, markPaid, pay, remove, voidInvoice };
}
