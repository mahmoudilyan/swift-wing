import { monthAfter, monthOf } from '@swift-wing/shared';
import type Stripe from 'stripe';
import type { BillingContext } from './billing-context.ts';
import { BillingError } from './billing-error.ts';
import { isRefusedByStripe, reachStripe } from './create-stripe.ts';

const checkoutIdentifier = 'swiftwing-qhvtzkpw';
const creditsPerPack = 1000;

function describeSession(
  { appUrl, isTaxOn }: BillingContext,
  customer: string,
): Stripe.Checkout.SessionCreateParams {
  return {
    customer,
    automatic_tax: { enabled: isTaxOn },
    ...(isTaxOn ? { customer_update: { address: 'auto' } } : {}),
    integration_identifier: checkoutIdentifier,
    success_url: `${appUrl}/settings/plan?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/settings/plan`,
  };
}

function readAddress({ url }: Stripe.Checkout.Session) {
  if (url === null) {
    throw new BillingError('billing_unreachable');
  }
  return url;
}

export async function expireOpenPlanSessions(
  { stripe }: Pick<BillingContext, 'stripe'>,
  customer: string,
) {
  for await (const { id, mode } of stripe.checkout.sessions.list({
    customer,
    status: 'open',
    limit: 100,
  })) {
    if (mode === 'subscription') {
      try {
        await stripe.checkout.sessions.expire(id);
      } catch (error) {
        if (!isRefusedByStripe(error)) {
          throw error;
        }
      }
    }
  }
}

export function openPlanCheckout(context: BillingContext, customer: string, priceId: string) {
  const { now, stripe } = context;
  return reachStripe(async () => {
    await expireOpenPlanSessions(context, customer);
    return readAddress(
      await stripe.checkout.sessions.create({
        ...describeSession(context, customer),
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: 1 }],
        subscription_data: {
          billing_cycle_anchor: Date.parse(monthAfter(monthOf(now()))) / 1000,
          proration_behavior: 'create_prorations',
          billing_mode: { type: 'flexible' },
        },
      }),
    );
  });
}

export function openCreditCheckout(
  context: BillingContext,
  customer: string,
  { credits, priceId, requestId }: { credits: number; priceId: string; requestId: string },
) {
  const { now, stripe } = context;
  const expiresAt = Math.floor(now().getTime() / 1000) + 60 * 60;
  return reachStripe(async () =>
    readAddress(
      await stripe.checkout.sessions.create(
        {
          ...describeSession(context, customer),
          mode: 'payment',
          line_items: [{ price: priceId, quantity: credits / creditsPerPack }],
          invoice_creation: { enabled: true },
          payment_intent_data: { setup_future_usage: 'off_session' },
          expires_at: expiresAt,
        },
        { idempotencyKey: `credits-${requestId}-checkout-${expiresAt}` },
      ),
    ),
  );
}
