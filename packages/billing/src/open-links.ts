import { findPayment } from '@swift-wing/database';
import type Stripe from 'stripe';
import type { BillingContext } from './billing-context.ts';
import { BillingError } from './billing-error.ts';
import { reachStripe } from './create-stripe.ts';
import { readSituation } from './read-situation.ts';

type Link = { url: string };

export async function openPortal(
  context: BillingContext,
  { purpose, workspaceId }: { purpose: 'cancel' | 'card'; workspaceId: string },
): Promise<Link> {
  const { account, current } = await readSituation(context, workspaceId);
  if (account === undefined) {
    throw new BillingError('nothing_to_cancel');
  }
  const { appUrl, portalConfiguration: configuration, stripe } = context;
  const returnUrl = `${appUrl}/settings/plan`;
  const completion = {
    after_completion: { type: 'redirect', redirect: { return_url: returnUrl } },
  } as const;
  const subscription = account.stripeSubscriptionId;
  let flow: Stripe.BillingPortal.SessionCreateParams.FlowData = {
    type: 'payment_method_update',
    ...completion,
  };
  if (purpose === 'cancel') {
    if (current === undefined || subscription === null || account.cancelsAt !== null) {
      throw new BillingError('nothing_to_cancel');
    }
    flow = { type: 'subscription_cancel', subscription_cancel: { subscription }, ...completion };
  }
  const { url } = await reachStripe(() =>
    stripe.billingPortal.sessions.create({
      customer: account.stripeCustomerId,
      configuration,
      return_url: returnUrl,
      flow_data: flow,
    }),
  );
  return { url };
}

export async function openInvoice(context: BillingContext, workspaceId: string): Promise<Link> {
  const { account } = await readSituation(context, workspaceId);
  if (account === undefined) {
    throw new BillingError('nothing_open');
  }
  const { data } = await reachStripe(() =>
    context.stripe.invoices.list({ customer: account.stripeCustomerId, status: 'open', limit: 1 }),
  );
  const url = data[0]?.hosted_invoice_url;
  if (typeof url !== 'string') {
    throw new BillingError('nothing_open');
  }
  return { url };
}

export async function findInvoiceFile(
  context: BillingContext,
  { paymentId, workspaceId }: { paymentId: string; workspaceId: string },
): Promise<Link> {
  const payment = await findPayment(context.database, { id: paymentId, workspaceId });
  if (payment === undefined) {
    throw new BillingError('no_invoice');
  }
  const { invoice_pdf: url } = await reachStripe(() =>
    context.stripe.invoices.retrieve(payment.stripeInvoiceId),
  );
  if (typeof url !== 'string') {
    throw new BillingError('no_invoice');
  }
  return { url };
}
