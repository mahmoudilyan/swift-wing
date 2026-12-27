export type FakePrice = {
  id: string;
  object: 'price';
  active: boolean;
  billing_scheme: 'per_unit' | 'tiered';
  currency: string;
  recurring: { interval: string; interval_count: number; usage_type: string } | null;
  unit_amount: number | null;
};

export type FakeCustomer = {
  id: string;
  object: 'customer';
  created: number;
  email: string | null;
  invoice_settings: { default_payment_method: string | null };
  metadata: Record<string, string>;
  name: string | null;
};

export type CardBehaviour = 'declined' | 'ok' | 'requires_action' | 'slow';

export type FakeMethod = {
  id: string;
  object: 'payment_method';
  type: 'card';
  created: number;
  customer: string;
  card: { brand: string; last4: string };
};

export type FakeIntent = {
  id: string;
  object: 'payment_intent';
  amount: number;
  customer: string;
  status: 'processing' | 'requires_action' | 'requires_payment_method' | 'succeeded';
};

export type FakeCharge = {
  id: string;
  object: 'charge';
  amount: number;
  amount_refunded: number;
  customer: string;
  payment_intent: string;
};

export type FakeDispute = { id: string; object: 'dispute'; charge: string; status: string };

export type FakeLine = {
  id: string;
  object: 'line_item';
  amount: number;
  period: { start: number; end: number };
  pricing: { type: 'price_details'; price_details: { price: string } };
  quantity: number;
};

export type FakeInvoice = {
  id: string;
  object: 'invoice';
  amount_due: number;
  amount_paid: number;
  billing_reason: string;
  created: number;
  currency: string;
  customer: string;
  default_payment_method: string | null;
  hosted_invoice_url: string | null;
  invoice_pdf: string | null;
  lines: { object: 'list'; data: FakeLine[]; has_more: false };
  parent: {
    type: 'subscription_details';
    subscription_details: { subscription: string };
  } | null;
  status: 'draft' | 'open' | 'paid' | 'void';
  status_transitions: { finalized_at: number | null; paid_at: number | null };
  total: number;
};

export type FakeInvoicePayment = {
  id: string;
  object: 'invoice_payment';
  invoice: string;
  payment: { type: 'payment_intent'; payment_intent: string };
  status: string;
};

export type FakeSubscription = {
  id: string;
  object: 'subscription';
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  created: number;
  customer: string;
  default_payment_method: string | null;
  items: {
    object: 'list';
    data: [
      {
        id: string;
        object: 'subscription_item';
        current_period_end: number;
        current_period_start: number;
        price: FakePrice;
        quantity: number;
      },
    ];
  };
  latest_invoice: string | null;
  metadata: Record<string, string>;
  pending_update: { expires_at: number; subscription_items: { price: string }[] } | null;
  status: 'active' | 'canceled' | 'past_due' | 'unpaid';
};

export type FakeSession = {
  id: string;
  object: 'checkout.session';
  created: number;
  customer: string;
  expires_at: number;
  invoice: string | null;
  mode: 'payment' | 'subscription';
  payment_status: 'paid' | 'unpaid';
  status: 'complete' | 'expired' | 'open';
  subscription: string | null;
  url: string | null;
};

export type SessionRequest = { anchor: number | undefined; price: string; quantity: number };

export type FakeEvent = {
  id: string;
  object: 'event';
  api_version: string;
  created: number;
  data: { object: { id: string; object: string; customer?: string } };
  livemode: false;
  type: string;
};

export type FakePortalSession = {
  id: string;
  object: 'billing_portal.session';
  customer: string;
  flow: string | undefined;
  url: string;
};

export type FakeObject =
  | FakeCharge
  | FakeCustomer
  | FakeDispute
  | FakeIntent
  | FakeInvoice
  | FakeMethod
  | FakePrice
  | FakeSession
  | FakeSubscription;

export class FakeStripeError extends Error {
  readonly statusCode: number;
  readonly type: string;
  readonly code: string | undefined;

  constructor(statusCode: number, type: string, message: string, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.type = type;
    this.code = code;
  }
}

export function refuse(message: string): FakeStripeError {
  return new FakeStripeError(400, 'invalid_request_error', message);
}

export function createStore({
  now,
  onEvent,
}: {
  now: () => Date;
  onEvent?: ((event: FakeEvent) => void) | undefined;
}) {
  let count = 0;
  const events: FakeEvent[] = [];
  const portalSessions: FakePortalSession[] = [];
  const createId = (prefix: string) => {
    count += 1;
    return `${prefix}_fake${String(count).padStart(6, '0')}`;
  };
  const time = () => Math.floor(now().getTime() / 1000);

  function announce(type: string, object: FakeEvent['data']['object']) {
    const event: FakeEvent = {
      id: createId('evt'),
      object: 'event',
      api_version: '2026-12-16.endive',
      created: time(),
      data: { object: structuredClone(object) },
      livemode: false,
      type,
    };
    events.push(event);
    onEvent?.(event);
  }

  return {
    announce,
    behaviours: new Map<string, CardBehaviour>(),
    charges: new Map<string, FakeCharge>(),
    createId,
    customers: new Map<string, FakeCustomer>(),
    disputes: new Map<string, FakeDispute>(),
    events,
    intents: new Map<string, FakeIntent>(),
    invoicePayments: new Map<string, FakeInvoicePayment>(),
    invoices: new Map<string, FakeInvoice>(),
    lastBilled: new Map<string, string>(),
    methods: new Map<string, FakeMethod>(),
    portalSessions,
    prices: new Map<string, FakePrice>(),
    sessionRequests: new Map<string, SessionRequest>(),
    sessions: new Map<string, FakeSession>(),
    subscriptions: new Map<string, FakeSubscription>(),
    time,
  };
}

export type FakeStore = ReturnType<typeof createStore>;

export function take<Value>(map: ReadonlyMap<string, Value>, id: string | null | undefined): Value {
  const value = map.get(id ?? '');
  if (value === undefined) {
    throw new FakeStripeError(
      404,
      'invalid_request_error',
      `No such object: ${id ?? ''}`,
      'resource_missing',
    );
  }
  return value;
}
