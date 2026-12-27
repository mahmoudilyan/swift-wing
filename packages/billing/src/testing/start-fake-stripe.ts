import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { text as readBody } from 'node:stream/consumers';
import Stripe from 'stripe';
import type { StripeServer } from '../create-stripe.ts';
import type { Plans } from '../plans.ts';
import { expand } from './expand.ts';
import { addCard, createSessions } from './fake-checkout.ts';
import type { NewCard } from './fake-checkout.ts';
import { createInvoices } from './fake-invoices.ts';
import { listRoutes } from './fake-routes.ts';
import { createStore, FakeStripeError, refuse, take } from './fake-store.ts';
import type { FakeEvent, FakePrice, FakeSession, FakeStore } from './fake-store.ts';
import { createSubscriptions } from './fake-subscriptions.ts';
import { parseForm, readList } from './parse-form.ts';

export type FakePlan = {
  key: string;
  name: string;
  monthlyCredits: number;
  monthlyPrice: number;
  creditPrice: number;
};

export type FakeFailure = 'answer_lost' | 'down' | 'key_in_use';

type FakeStripeOptions = {
  now?: () => Date;
  onEvent?: (event: FakeEvent) => void;
  plans: readonly FakePlan[];
  creditPriceWithoutPlan?: number;
};

type Answer = { status: number; body: object };

export type SentRequest = { method: string; path: string; key: string | undefined; body: string };

export const fakeSecretKey = 'sk_test_fake';
export const fakeWebhookSecret = 'whsec_fake';

function describeFailure(error: unknown): Answer {
  if (error instanceof FakeStripeError) {
    const { code, message, statusCode, type } = error;
    return { status: statusCode, body: { error: { code, message, type } } };
  }
  throw error;
}

export type FakeStripe = {
  addCard: (customer: string, card?: NewCard) => string;
  cancelInPortal: (subscriptionId: string) => void;
  completeCheckout: (id: string, card?: NewCard & { isSlow?: boolean }) => FakeSession;
  confirmInvoice: (invoiceId: string) => void;
  fail: (pattern: RegExp, failure: FakeFailure) => void;
  loseDispute: (invoiceId: string) => void;
  planSettings: Plans;
  recover: () => void;
  refund: (invoiceId: string, amount: number) => void;
  renewAll: () => void;
  requests: SentRequest[];
  server: StripeServer;
  settleCheckout: (id: string) => void;
  stop: () => Promise<void>;
  store: FakeStore;
};

export async function startFakeStripe({
  creditPriceWithoutPlan,
  now = () => new Date(),
  onEvent,
  plans,
}: FakeStripeOptions): Promise<FakeStripe> {
  const store = createStore({ now, onEvent });
  const invoices = createInvoices(store);
  const subscriptions = createSubscriptions(store, invoices);
  const sessions = createSessions(store, { invoices, subscriptions });
  const routes = listRoutes({ invoices, sessions, store, subscriptions });
  const answered = new Map<string, { request: string; answer: Answer }>();
  const failures = new Map<RegExp, FakeFailure>();
  const requests: SentRequest[] = [];

  function addPrice(id: string, amount: number, isMonthly: boolean) {
    const price: FakePrice = {
      id,
      object: 'price',
      active: true,
      billing_scheme: 'per_unit',
      currency: 'usd',
      recurring: isMonthly
        ? { interval: 'month', interval_count: 1, usage_type: 'licensed' }
        : null,
      unit_amount: amount,
    };
    store.prices.set(id, price);
    return id;
  }

  const planSettings = {
    plans: plans.map(({ creditPrice, key, monthlyCredits, monthlyPrice, name }) => ({
      key,
      name,
      monthlyCredits,
      priceId: addPrice(`price_${key}`, monthlyPrice, true),
      creditPriceId: addPrice(`price_${key}_credits`, creditPrice, false),
      retired: false,
    })),
    creditPriceWithoutPlanId:
      creditPriceWithoutPlan === undefined
        ? null
        : addPrice('price_credits', creditPriceWithoutPlan, false),
  };

  function route({ body, method, path }: SentRequest): Answer {
    const url = new URL(path, 'http://stripe.test');
    const form = parseForm(method === 'POST' ? body : url.search);
    try {
      if ('payment_method_types' in form) {
        throw refuse('Swiftwing never chooses the payment methods itself');
      }
      for (const [routeMethod, pattern, answer] of routes) {
        const match = pattern.exec(url.pathname.replace('/v1/', ''));
        if (match !== null && routeMethod === method) {
          const found = answer({ form, id: decodeURIComponent(match[1] ?? '') });
          return { status: 200, body: expand(store, found, readList(form, 'expand')) };
        }
      }
      throw refuse(`The fake Stripe has no ${method} ${url.pathname}`);
    } catch (error) {
      return describeFailure(error);
    }
  }

  function answerOnce(request: SentRequest): Answer {
    const { body, key, method, path } = request;
    if (key === undefined) {
      return route(request);
    }
    const description = `${method} ${path} ${body}`;
    const earlier = answered.get(key);
    if (earlier === undefined) {
      const answer = route(request);
      answered.set(key, { request: description, answer });
      return answer;
    }
    return earlier.request === description
      ? earlier.answer
      : {
          status: 400,
          body: { error: { type: 'idempotency_error', message: 'The key was used before' } },
        };
  }

  async function handle(message: IncomingMessage, response: ServerResponse) {
    const { headers, method = 'GET', url: path = '/' } = message;
    const key = headers['idempotency-key'];
    const request = {
      method,
      path,
      key: typeof key === 'string' ? key : undefined,
      body: await readBody(message),
    };
    requests.push(request);
    const failure = [...failures].find(([pattern]) => pattern.test(`${method} ${path}`))?.[1];
    if (failure === 'down') {
      response.destroy();
      return;
    }
    if (failure === 'key_in_use') {
      response.writeHead(409, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          error: {
            type: 'idempotency_error',
            code: 'idempotency_key_in_use',
            message: 'Another request with this key is still running',
          },
        }),
      );
      return;
    }
    const isKnown = headers.authorization === `Bearer ${fakeSecretKey}`;
    const { body, status } = isKnown
      ? answerOnce(request)
      : { status: 401, body: { error: { type: 'invalid_request_error', message: 'Wrong key' } } };
    if (failure === 'answer_lost') {
      response.destroy();
      return;
    }
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  }

  const httpServer = createServer((message, response) => {
    handle(message, response).catch((error: unknown) => {
      response.destroy(error instanceof Error ? error : undefined);
    });
  });
  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const address = httpServer.address();
  const server: StripeServer = {
    host: '127.0.0.1',
    port: typeof address === 'object' && address !== null ? address.port : 0,
    protocol: 'http',
  };

  function refund(invoiceId: string, amount: number) {
    const payment = [...store.invoicePayments.values()].find(
      ({ invoice }) => invoice === invoiceId,
    );
    const charge = [...store.charges.values()].find(
      ({ payment_intent: intent }) => intent === payment?.payment.payment_intent,
    );
    const known = take(store.charges, charge?.id);
    known.amount_refunded += amount;
    store.announce('charge.refunded', known);
    return known;
  }

  function loseDispute(invoiceId: string) {
    const charge = refund(invoiceId, 0);
    const dispute = {
      id: store.createId('du'),
      object: 'dispute',
      charge: charge.id,
      status: 'lost',
    } as const;
    store.disputes.set(dispute.id, dispute);
    store.announce('charge.dispute.closed', dispute);
  }

  return {
    server,
    planSettings,
    requests,
    store,
    addCard: (customer: string, card?: NewCard) => {
      const id = addCard(store, customer, card);
      take(store.customers, customer).invoice_settings.default_payment_method = id;
      store.announce('customer.updated', take(store.customers, customer));
      return id;
    },
    cancelInPortal: (subscriptionId: string) => {
      const subscription = take(store.subscriptions, subscriptionId);
      subscription.cancel_at = subscription.items.data[0].current_period_end;
      store.announce('customer.subscription.updated', subscription);
    },
    completeCheckout: sessions.complete,
    confirmInvoice: (invoiceId: string) => {
      invoices.markPaid(take(store.invoices, invoiceId));
    },
    fail: (pattern: RegExp, failure: FakeFailure) => {
      failures.set(pattern, failure);
    },
    loseDispute,
    recover: () => {
      failures.clear();
    },
    refund,
    renewAll: subscriptions.renewAll,
    settleCheckout: sessions.settle,
    stop: async () => {
      httpServer.close();
      httpServer.closeAllConnections();
      await once(httpServer, 'close');
    },
  };
}

export function signEvent(event: FakeEvent, secret = fakeWebhookSecret) {
  const body = JSON.stringify(event);
  return { body, signature: Stripe.webhooks.generateTestHeaderString({ payload: body, secret }) };
}
