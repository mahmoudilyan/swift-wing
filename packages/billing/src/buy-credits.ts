import { creditsPerPack } from '@swift-wing/shared';
import type { CreditPurchase, CreditPurchaseAnswer } from '@swift-wing/shared';
import type Stripe from 'stripe';
import type { BillingContext, Buyer } from './billing-context.ts';
import { BillingError } from './billing-error.ts';
import { reachStripe, readStripeError } from './create-stripe.ts';
import { ensureCustomer } from './customer.ts';
import { openCreditCheckout } from './open-checkout.ts';
import { cancelInvoice, findPaymentPage, sendPayment, syncAfterPayment } from './pay-in-place.ts';
import { findCreditPrice, readSituation } from './read-situation.ts';

const confirmCodes: readonly (string | undefined)[] = [
  'authentication_required',
  'invoice_payment_intent_requires_action',
];

type Payment = CreditPurchase & { customer: string; method: string; priceId: string };

async function prepareInvoice(
  { stripe }: BillingContext,
  { amount, credits, customer, method, priceId, requestId }: Payment,
) {
  const once = (step: string) => ({ idempotencyKey: `credits-${requestId}-${step}` });
  const { id } = await stripe.invoices.create(
    {
      customer,
      collection_method: 'charge_automatically',
      auto_advance: false,
      pending_invoice_items_behavior: 'exclude',
      default_payment_method: method,
    },
    once('create'),
  );
  await stripe.invoiceItems.create(
    {
      customer,
      invoice: id,
      pricing: { price: priceId },
      quantity: credits / creditsPerPack,
    },
    once('item'),
  );
  const { total } = await stripe.invoices.retrieve(id);
  if (total !== amount) {
    await stripe.invoices.del(id);
    return undefined;
  }
  await stripe.invoices.finalizeInvoice(id, { auto_advance: false }, once('finalize'));
  return id;
}

async function payInPlace(
  context: BillingContext,
  payment: Payment,
): Promise<CreditPurchaseAnswer> {
  const { credits, customer, method, requestId } = payment;
  const { stripe } = context;
  const invoice = await reachStripe(() => prepareInvoice(context, payment));
  if (invoice === undefined) {
    throw new BillingError('price_changed');
  }
  let paid: Stripe.Invoice;
  try {
    paid = await sendPayment(context, customer, () =>
      stripe.invoices.pay(
        invoice,
        { payment_method: method, off_session: false },
        { idempotencyKey: `credits-${requestId}-pay` },
      ),
    );
  } catch (error) {
    const failure = readStripeError(error);
    if (confirmCodes.includes(failure?.code ?? '')) {
      return {
        status: 'redirect',
        url: await reachStripe(() => findPaymentPage(context, invoice)),
      };
    }
    if (failure === undefined) {
      throw error;
    }
    await cancelInvoice(context, invoice);
    throw new BillingError(
      failure.kind === 'declined' ? 'card_declined' : 'billing_unreachable',
      error,
    );
  }
  await syncAfterPayment(context, customer);
  return paid.status === 'paid' ? { status: 'paid', credits } : { status: 'processing' };
}

export async function buyCredits(
  context: BillingContext,
  buyer: Buyer,
  purchase: CreditPurchase,
): Promise<CreditPurchaseAnswer> {
  const situation = await readSituation(context, buyer.workspaceId);
  const price = findCreditPrice(await context.catalog.load(), situation);
  if (price === null || situation.freeCredits === null) {
    throw new BillingError('cannot_buy');
  }
  const { amount, credits, requestId, useSavedMethod } = purchase;
  if ((price.amount * credits) / creditsPerPack !== amount) {
    throw new BillingError('price_changed');
  }
  const { priceId } = price;
  const customer = await ensureCustomer(context, buyer);
  const method = situation.account?.paymentMethodId ?? null;
  if (method === null || context.isTaxOn || !useSavedMethod) {
    const url = await openCreditCheckout(context, customer, { credits, priceId, requestId });
    return { status: 'redirect', url };
  }
  return payInPlace(context, { ...purchase, customer, method, priceId });
}
