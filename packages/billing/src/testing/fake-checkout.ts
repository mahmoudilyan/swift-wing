import type { FakeInvoices } from './fake-invoices.ts';
import { refuse, take } from './fake-store.ts';
import type { CardBehaviour, FakeSession, FakeStore, SessionRequest } from './fake-store.ts';
import type { FakeSubscriptions } from './fake-subscriptions.ts';

export type NewCard = { behaviour?: CardBehaviour; brand?: string; lastFour?: string };

export function addCard(
  store: FakeStore,
  customer: string,
  { behaviour = 'ok', brand = 'visa', lastFour = '4417' }: NewCard = {},
) {
  const id = store.createId('pm');
  store.methods.set(id, {
    id,
    object: 'payment_method',
    type: 'card',
    created: store.time(),
    customer,
    card: { brand, last4: lastFour },
  });
  store.behaviours.set(id, behaviour);
  return id;
}

export function createSessions(
  store: FakeStore,
  { invoices, subscriptions }: { invoices: FakeInvoices; subscriptions: FakeSubscriptions },
) {
  function open(
    request: SessionRequest & Pick<FakeSession, 'customer' | 'mode'> & { expiresAt?: number },
  ) {
    const { anchor, customer, expiresAt, mode, price, quantity } = request;
    take(store.customers, customer);
    take(store.prices, price);
    const id = store.createId('cs');
    const session: FakeSession = {
      id,
      object: 'checkout.session',
      created: store.time(),
      customer,
      expires_at: expiresAt ?? store.time() + 24 * 60 * 60,
      invoice: null,
      mode,
      payment_status: 'unpaid',
      status: 'open',
      subscription: null,
      url: `https://checkout.stripe.com/c/pay/${id}`,
    };
    store.sessions.set(id, session);
    store.sessionRequests.set(id, { anchor, price, quantity });
    return session;
  }

  function expire(id: string) {
    const session = take(store.sessions, id);
    if (session.status !== 'open') {
      throw refuse(`This session is ${session.status}`);
    }
    session.status = 'expired';
    session.url = null;
    return session;
  }

  function payPack(session: FakeSession, method: string) {
    const { price, quantity } = take(store.sessionRequests, session.id);
    const invoice = invoices.create({
      billingReason: 'manual',
      customer: session.customer,
      method,
    });
    invoices.addPrice(invoice.id, price, quantity);
    invoices.finalize(invoice.id);
    invoices.pay(invoice.id);
    session.invoice = invoice.id;
    session.payment_status = 'paid';
  }

  function startPlan(session: FakeSession, method: string) {
    const { anchor, price } = take(store.sessionRequests, session.id);
    const subscription = subscriptions.start({
      anchor: anchor ?? 0,
      customer: session.customer,
      method,
      price,
    });
    session.subscription = subscription.id;
    session.invoice = subscription.latest_invoice;
    session.payment_status = 'paid';
  }

  function complete(id: string, { isSlow = false, ...card }: NewCard & { isSlow?: boolean } = {}) {
    const session = take(store.sessions, id);
    if (session.status !== 'open') {
      throw refuse(`This session is ${session.status}`);
    }
    const method = addCard(store, session.customer, card);
    session.status = 'complete';
    session.url = null;
    if (!isSlow) {
      if (session.mode === 'payment') {
        payPack(session, method);
      } else {
        startPlan(session, method);
      }
    }
    store.announce('checkout.session.completed', session);
    return session;
  }

  function settle(id: string) {
    const session = take(store.sessions, id);
    payPack(session, addCard(store, session.customer));
    store.announce('checkout.session.async_payment_succeeded', session);
  }

  return { complete, expire, open, settle };
}

export type FakeSessions = ReturnType<typeof createSessions>;
