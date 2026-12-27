import type { FakeSessions } from './fake-checkout.ts';
import type { FakeInvoices } from './fake-invoices.ts';
import { refuse, take } from './fake-store.ts';
import type { FakeStore, FakeSubscription } from './fake-store.ts';
import type { FakeSubscriptions } from './fake-subscriptions.ts';
import { readNumber, readText } from './parse-form.ts';
import type { Form } from './parse-form.ts';

type Request = { form: Form; id: string };
export type Route = [method: string, path: RegExp, answer: (request: Request) => object];

type Parts = {
  invoices: FakeInvoices;
  sessions: FakeSessions;
  store: FakeStore;
  subscriptions: FakeSubscriptions;
};

function list(data: readonly object[], form: Form = {}) {
  const limit = readNumber(form, 'limit') ?? 10;
  return { object: 'list', data: data.slice(0, limit), has_more: false, url: '/' };
}

function needText(form: Form, ...path: string[]) {
  const text = readText(form, ...path);
  if (text === undefined) {
    throw refuse(`Missing required param: ${path.join('.')}`);
  }
  return text;
}

function newestFirst<Item extends { created: number; id: string }>(items: Iterable<Item>) {
  return [...items].toSorted(
    (one, other) => other.created - one.created || other.id.localeCompare(one.id),
  );
}

function readMetadata(form: Form, existing: Record<string, string>) {
  const { metadata } = form;
  const changed = typeof metadata === 'object' ? Object.entries(metadata) : [];
  const merged = { ...existing };
  for (const [key, value] of changed) {
    merged[key] = typeof value === 'string' ? value : '';
  }
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== ''));
}

function listCustomerRoutes({ store }: Parts): Route[] {
  return [
    [
      'POST',
      /^customers$/,
      ({ form }) => {
        const customer = {
          id: store.createId('cus'),
          object: 'customer',
          created: store.time(),
          email: readText(form, 'email') ?? null,
          invoice_settings: { default_payment_method: null },
          metadata: readMetadata(form, {}),
          name: readText(form, 'name') ?? null,
        } as const;
        store.customers.set(customer.id, {
          ...customer,
          invoice_settings: { ...customer.invoice_settings },
        });
        return customer;
      },
    ],
    ['GET', /^customers\/([^/]+)$/, ({ id }) => take(store.customers, id)],
    [
      'POST',
      /^customers\/([^/]+)$/,
      ({ form, id }) => {
        const customer = take(store.customers, id);
        const method = readText(form, 'invoice_settings', 'default_payment_method');
        customer.name = readText(form, 'name') ?? customer.name;
        if (method !== undefined) {
          customer.invoice_settings.default_payment_method = take(store.methods, method).id;
        }
        store.announce('customer.updated', customer);
        return customer;
      },
    ],
    [
      'GET',
      /^customers\/([^/]+)\/payment_methods$/,
      ({ form, id }) =>
        list(
          newestFirst(store.methods.values()).filter(({ customer }) => customer === id),
          form,
        ),
    ],
    ['GET', /^payment_methods\/([^/]+)$/, ({ id }) => take(store.methods, id)],
    ['GET', /^prices\/([^/]+)$/, ({ id }) => take(store.prices, id)],
    ['GET', /^charges\/([^/]+)$/, ({ id }) => take(store.charges, id)],
    ['GET', /^disputes\/([^/]+)$/, ({ id }) => take(store.disputes, id)],
  ];
}

function changeCancellation(subscription: FakeSubscription, form: Form) {
  const atPeriodEnd = readText(form, 'cancel_at_period_end');
  const cancelAt = readText(form, 'cancel_at');
  if (atPeriodEnd !== undefined) {
    subscription.cancel_at_period_end = atPeriodEnd === 'true';
  }
  if (cancelAt !== undefined) {
    subscription.cancel_at = cancelAt === '' ? null : Number(cancelAt);
  }
}

const pendingParameters: readonly string[] = [
  'expand',
  'items',
  'payment_behavior',
  'proration_behavior',
  'proration_date',
];

function updateSubscription({ store, subscriptions }: Parts, { form, id }: Request) {
  const subscription = take(store.subscriptions, id);
  if (subscription.status === 'canceled') {
    throw refuse('A canceled subscription can only update its metadata');
  }
  const price = readText(form, 'items', '0', 'price');
  if (readText(form, 'payment_behavior') === 'pending_if_incomplete') {
    const refused = Object.keys(form).filter((key) => !pendingParameters.includes(key));
    if (refused.length > 0) {
      throw refuse(`Pending updates do not accept ${refused.join(', ')}`);
    }
  }
  if (price !== undefined) {
    if (needText(form, 'items', '0', 'id') !== subscription.items.data[0].id) {
      throw refuse('The item does not belong to this subscription');
    }
    if (needText(form, 'proration_behavior') === 'always_invoice') {
      const at = readNumber(form, 'proration_date') ?? store.time();
      return subscriptions.upgrade(subscription, price, at);
    }
    subscriptions.setPrice(subscription, price);
  }
  changeCancellation(subscription, form);
  subscription.metadata = readMetadata(form, subscription.metadata);
  const method = readText(form, 'default_payment_method');
  if (method !== undefined) {
    subscription.default_payment_method = take(store.methods, method).id;
  }
  store.announce('customer.subscription.updated', subscription);
  return subscription;
}

function listSubscriptionRoutes(parts: Parts): Route[] {
  const { store, subscriptions } = parts;
  return [
    [
      'GET',
      /^subscriptions$/,
      ({ form }) =>
        list(
          newestFirst(store.subscriptions.values()).filter(
            ({ customer }) => customer === readText(form, 'customer'),
          ),
          form,
        ),
    ],
    ['GET', /^subscriptions\/([^/]+)$/, ({ id }) => take(store.subscriptions, id)],
    ['POST', /^subscriptions\/([^/]+)$/, (request) => updateSubscription(parts, request)],
    ['DELETE', /^subscriptions\/([^/]+)$/, ({ id }) => subscriptions.cancel(id)],
    [
      'POST',
      /^billing_portal\/sessions$/,
      ({ form }) => {
        needText(form, 'configuration');
        needText(form, 'return_url');
        const id = store.createId('bps');
        const session = {
          id,
          object: 'billing_portal.session',
          customer: take(store.customers, readText(form, 'customer')).id,
          flow: readText(form, 'flow_data', 'type'),
          url: `https://billing.stripe.com/p/session/${id}`,
        } as const;
        store.portalSessions.push(session);
        return session;
      },
    ],
  ];
}

function listInvoiceRoutes({ invoices, store, subscriptions }: Parts): Route[] {
  return [
    [
      'GET',
      /^invoices$/,
      ({ form }) => {
        const since = readNumber(form, 'created', 'gte') ?? 0;
        const status = readText(form, 'status');
        return list(
          newestFirst(store.invoices.values()).filter(
            (invoice) =>
              invoice.customer === readText(form, 'customer') &&
              invoice.created >= since &&
              (status === undefined || invoice.status === status),
          ),
          form,
        );
      },
    ],
    [
      'POST',
      /^invoices$/,
      ({ form }) =>
        invoices.create({
          billingReason: 'manual',
          customer: take(store.customers, readText(form, 'customer')).id,
          method: readText(form, 'default_payment_method') ?? null,
        }),
    ],
    [
      'POST',
      /^invoices\/create_preview$/,
      ({ form }) =>
        subscriptions.preview(
          needText(form, 'subscription'),
          needText(form, 'subscription_details', 'items', '0', 'price'),
          readNumber(form, 'subscription_details', 'proration_date') ?? store.time(),
        ),
    ],
    [
      'POST',
      /^invoiceitems$/,
      ({ form }) =>
        invoices.addPrice(
          needText(form, 'invoice'),
          needText(form, 'pricing', 'price'),
          readNumber(form, 'quantity') ?? 1,
        ),
    ],
    ['GET', /^invoices\/([^/]+)$/, ({ id }) => take(store.invoices, id)],
    ['DELETE', /^invoices\/([^/]+)$/, ({ id }) => invoices.remove(id)],
    ['POST', /^invoices\/([^/]+)\/finalize$/, ({ id }) => invoices.finalize(id)],
    [
      'POST',
      /^invoices\/([^/]+)\/pay$/,
      ({ form, id }) => invoices.pay(id, readText(form, 'payment_method')),
    ],
    ['POST', /^invoices\/([^/]+)\/void$/, ({ id }) => invoices.voidInvoice(id)],
    [
      'GET',
      /^invoice_payments$/,
      ({ form }) => {
        const invoice = readText(form, 'invoice');
        const intent = readText(form, 'payment', 'payment_intent');
        return list(
          [...store.invoicePayments.values()].filter(
            (payment) => payment.invoice === invoice || payment.payment.payment_intent === intent,
          ),
          form,
        );
      },
    ],
  ];
}

function listCheckoutRoutes({ sessions, store }: Parts): Route[] {
  return [
    [
      'POST',
      /^checkout\/sessions$/,
      ({ form }) => {
        const mode = needText(form, 'mode') === 'subscription' ? 'subscription' : 'payment';
        const expiresAt = readNumber(form, 'expires_at');
        needText(form, 'success_url');
        return sessions.open({
          anchor: readNumber(form, 'subscription_data', 'billing_cycle_anchor'),
          customer: needText(form, 'customer'),
          mode,
          price: needText(form, 'line_items', '0', 'price'),
          quantity: readNumber(form, 'line_items', '0', 'quantity') ?? 1,
          ...(expiresAt === undefined ? {} : { expiresAt }),
        });
      },
    ],
    [
      'GET',
      /^checkout\/sessions$/,
      ({ form }) =>
        list(
          newestFirst(store.sessions.values()).filter(
            ({ customer, status }) =>
              customer === readText(form, 'customer') && status === readText(form, 'status'),
          ),
          form,
        ),
    ],
    ['GET', /^checkout\/sessions\/([^/]+)$/, ({ id }) => take(store.sessions, id)],
    ['POST', /^checkout\/sessions\/([^/]+)\/expire$/, ({ id }) => sessions.expire(id)],
  ];
}

export function listRoutes(parts: Parts): Route[] {
  return [
    ...listCustomerRoutes(parts),
    ...listSubscriptionRoutes(parts),
    ...listInvoiceRoutes(parts),
    ...listCheckoutRoutes(parts),
  ];
}
